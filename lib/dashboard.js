'use strict';
// Polling loop and in-memory state management for PR Dashboard.

const { fetchDashboardData, fetchFollowingPrs, fetchGoneNodes } = require('./github');
const { diff, goneEvents } = require('./events');
const { createNotifier } = require('./notify');
const { normalizeLogin, saveFollowing, MAX_FOLLOWING } = require('./config');

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function createDashboard(config, deps = {}) {
  const fetchData = deps.fetchDashboardData || fetchDashboardData;
  const fetchFollowing = deps.fetchFollowingPrs || fetchFollowingPrs;
  const fetchGone = deps.fetchGoneNodes || fetchGoneNodes;
  const persistFollowing = deps.saveFollowing || saveFollowing;
  const configFile = deps.configFile || null;
  const logger = deps.logger || console;
  const notifier = deps.notifier || createNotifier({ logger });
  const dashboardUrl = `http://localhost:${config.port}/`;

  let following = [...(config.following || [])];
  let followingVersion = 0;

  let state = {
    viewer: null,
    mine: [],
    review: [],
    reReview: [],
    following: [...following],
    followingPrs: [],
    events: [],
    updatedAt: null,
    error: null,
    rateLimit: null,
    pollSeconds: config.pollSeconds,
    staleDays: config.staleDays,
    lang: config.lang,
  };

  let snapshot = null;
  let inflight = null;
  let timer = null;
  let stopped = false;

  async function lookupGone(prev, mine, me) {
    const still = new Set(mine.map((p) => p.url));
    const ids = [...prev.mine.values()].filter((p) => !still.has(p.url)).map((p) => p.id);
    if (!ids.length) return [];
    try {
      const nodes = await fetchGone(ids);
      return goneEvents(nodes, me, config.lang);
    } catch (e) {
      logger.error(`[${new Date().toISOString()}] [gone] ${e.message}`);
      return [];
    }
  }

  async function doPoll() {
    const versionAtStart = followingVersion;
    const activeFollowing = [...following];
    try {
      const { viewer, rateLimit, mine, review, reReview, followingPrs = [] } = await fetchData(
        config.filter,
        { following: activeFollowing },
      );
      const events = diff(snapshot, { mine, review, reReview }, config.lang);
      if (snapshot) events.push(...(await lookupGone(snapshot, mine, viewer.login)));

      snapshot = {
        mine: new Map(mine.map((p) => [p.url, p])),
        review: new Set(review.map((p) => p.url)),
        reReview: new Set(reReview.map((p) => p.url)),
      };

      // If `following` changed while this poll was running, do not overwrite newer following data.
      const nextFollowingPrs = followingVersion === versionAtStart
        ? followingPrs
        : state.followingPrs;

      state = {
        ...state,
        viewer,
        mine,
        review,
        reReview,
        following: [...following],
        followingPrs: nextFollowingPrs,
        events: [...events, ...state.events].slice(0, 50),
        rateLimit,
        updatedAt: new Date().toISOString(),
        error: null,
      };

      for (const e of events) logger.log(`[${e.at}] ${e.repo}#${e.number} — ${e.message}`);
      if (events.length && config.notify) {
        notifier.notifyEvents(events, { dashboardUrl, lang: config.lang });
      }
    } catch (e) {
      state = { ...state, error: e.message };
      logger.error(`[${new Date().toISOString()}] [poll] ${e.message}`);
    }
  }

  function poll() {
    if (!inflight) inflight = doPoll().finally(() => { inflight = null; });
    return inflight;
  }

  async function updateFollowing({ action, login: rawLogin }) {
    const login = normalizeLogin(rawLogin);
    if (!login) throw badRequest('Invalid GitHub username');

    if (action === 'add') {
      if (following.includes(login)) return state;
      if (following.length >= MAX_FOLLOWING) {
        throw badRequest(`Maximum of ${MAX_FOLLOWING} followed users reached`);
      }

      const nextList = [...following, login];
      following = nextList;
      const version = ++followingVersion;
      if (configFile) persistFollowing(configFile, following);

      // Fetch only the lightweight following query directly, and update `state` atomically
      // once PRs arrive so GET /api/state never exposes a half-loaded empty list.
      try {
        const prs = await fetchFollowing(config.filter, nextList);
        if (version === followingVersion) {
          state = {
            ...state,
            following: [...following],
            followingPrs: prs,
          };
        }
      } catch (e) {
        logger.error(`[${new Date().toISOString()}] [following] ${e.message}`);
        if (version === followingVersion) {
          state = { ...state, following: [...following] };
        }
        throw e;
      }
      return state;
    }

    if (action === 'remove') {
      if (following.includes(login)) {
        following = following.filter((u) => u !== login);
        followingVersion += 1;
        if (configFile) persistFollowing(configFile, following);
        const remaining = new Set(following);
        state = {
          ...state,
          following: [...following],
          followingPrs: state.followingPrs.filter((p) => remaining.has(String(p.author || '').toLowerCase())),
        };
      }
      return state;
    }

    throw badRequest('Invalid action (expected "add" or "remove")');
  }

  async function loop() {
    await poll();
    if (!stopped) {
      timer = setTimeout(loop, config.pollSeconds * 1000);
    }
  }

  function start() {
    stopped = false;
    loop();
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return {
    getState: () => state,
    poll,
    updateFollowing,
    start,
    stop,
  };
}

module.exports = { createDashboard };
