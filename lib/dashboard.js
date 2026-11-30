'use strict';
// Polling loop and in-memory state management for PR Dashboard.

const { fetchDashboardData, fetchFollowingPrs, fetchGoneNodes } = require('./github');
const { diff, goneEvents } = require('./events');
const { createNotifier } = require('./notify');
const { normalizeLogin, saveFollowing, MAX_FOLLOWING } = require('./config');
const { IDE_SPECS, createRepoResolver, launchAction } = require('./actions');
const { EMPTY_UPDATE } = require('./updater');

const LOW_QUOTA_THRESHOLD = 200;
const MAX_BACKOFF_FACTOR = 8;

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function createDashboard(config, deps = {}) {
  const fetchData = deps.fetchDashboardData || fetchDashboardData;
  const fetchFollowing = deps.fetchFollowingPrs || fetchFollowingPrs;
  const fetchGone = deps.fetchGoneNodes || fetchGoneNodes;
  const persistFollowing = deps.saveFollowing || saveFollowing;
  const resolver = deps.resolver || createRepoResolver(config);
  const actionLauncher = deps.launchAction || launchAction;
  const configFile = deps.configFile || null;
  const logger = deps.logger || console;
  const notifier = deps.notifier || createNotifier({ logger });
  const dashboardUrl = `http://localhost:${config.port}/`;

  let following = [...(config.following || [])];
  let followingVersion = 0;
  let backoffFactor = 1;
  let nextPollSeconds = config.pollSeconds;

  function buildCapabilities(mine, review, reReview, followingPrs) {
    const ide = config.ide || null;
    const claude = Boolean(config.claude);
    const localRepos = (ide || claude)
      ? resolver.listAvailable([...mine, ...review, ...reReview, ...followingPrs].map((p) => p.repo))
      : [];
    return {
      ide,
      ideLabel: ide ? (IDE_SPECS[ide]?.label || ide) : null,
      claude,
      localRepos,
    };
  }

  let state = {
    viewer: null,
    mine: [],
    review: [],
    reReview: [],
    following: [...following],
    followingPrs: [],
    events: [],
    capabilities: buildCapabilities([], [], [], []),
    update: { ...EMPTY_UPDATE },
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
      const { viewer, rateLimit, mine, review, reReview, followingPrs = [], followingError = null } = await fetchData(
        config.filter,
        { following: activeFollowing },
      );
      if (followingError) {
        logger.error(`[${new Date().toISOString()}] [following] ${followingError}`);
      }
      const events = diff(snapshot, { mine, review, reReview }, config.lang);
      if (snapshot) events.push(...(await lookupGone(snapshot, mine, viewer.login)));

      snapshot = {
        mine: new Map(mine.map((p) => [p.url, p])),
        review: new Set(review.map((p) => p.url)),
        reReview: new Set(reReview.map((p) => p.url)),
      };

      // Reset rate-limit backoff on success, or throttle gently when quota is low.
      backoffFactor = 1;
      const lowQuota = typeof rateLimit?.remaining === 'number' && rateLimit.remaining < LOW_QUOTA_THRESHOLD;
      nextPollSeconds = lowQuota ? Math.max(config.pollSeconds * 2, 300) : config.pollSeconds;

      // If `following` changed while this poll was running, or its query failed transiently,
      // keep the last known following data rather than wiping it out.
      const nextFollowingPrs = (followingVersion === versionAtStart && Array.isArray(followingPrs))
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
        capabilities: buildCapabilities(mine, review, reReview, nextFollowingPrs),
        events: [...events, ...state.events].slice(0, 50),
        rateLimit,
        pollSeconds: nextPollSeconds,
        updatedAt: new Date().toISOString(),
        error: null,
      };

      for (const e of events) logger.log(`[${e.at}] ${e.repo}#${e.number} — ${e.message}`);
      if (events.length && config.notify) {
        notifier.notifyEvents(events, { dashboardUrl, lang: config.lang });
      }
    } catch (e) {
      if (e?.code === 'gh-rate-limit') {
        backoffFactor = Math.min(backoffFactor * 2, MAX_BACKOFF_FACTOR);
        nextPollSeconds = Math.min(config.pollSeconds * backoffFactor, 3600);
      }
      state = { ...state, pollSeconds: nextPollSeconds, error: e.message };
      logger.error(`[${new Date().toISOString()}] [poll] ${e.message}`);
    }
  }

  function poll() {
    if (!inflight) inflight = doPoll().finally(() => { inflight = null; });
    return inflight;
  }

  async function updateFollowing({ action, login: rawLogin }) {
    const login = normalizeLogin(rawLogin);
    if (!login) throw httpError(400, 'Invalid GitHub username');

    if (action === 'add') {
      if (following.includes(login)) return state;
      if (following.length >= MAX_FOLLOWING) {
        throw httpError(400, `Maximum of ${MAX_FOLLOWING} followed users reached`);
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
            capabilities: buildCapabilities(state.mine, state.review, state.reReview, prs),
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
        const nextFollowingPrs = state.followingPrs.filter((p) => remaining.has(String(p.author || '').toLowerCase()));
        state = {
          ...state,
          following: [...following],
          followingPrs: nextFollowingPrs,
          capabilities: buildCapabilities(state.mine, state.review, state.reReview, nextFollowingPrs),
        };
      }
      return state;
    }

    throw httpError(400, 'Invalid action (expected "add" or "remove")');
  }

  async function runAction({ action, prUrl }) {
    if (typeof prUrl !== 'string' || !prUrl) {
      throw httpError(400, 'Missing PR URL');
    }
    const allPrs = [...state.mine, ...state.review, ...state.reReview, ...state.followingPrs];
    const pr = allPrs.find((p) => p.url === prUrl);
    if (!pr) {
      throw httpError(404, 'PR not found in current dashboard state');
    }
    try {
      return actionLauncher({ action, pr, config, resolver });
    } catch (e) {
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
  }

  async function loop() {
    await poll();
    if (!stopped) {
      timer = setTimeout(loop, nextPollSeconds * 1000);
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

  function setUpdateInfo(update) {
    state = { ...state, update: update ? { ...update } : { ...EMPTY_UPDATE } };
  }

  return {
    getState: () => state,
    poll,
    updateFollowing,
    runAction,
    setUpdateInfo,
    start,
    stop,
  };
}

module.exports = { createDashboard };
