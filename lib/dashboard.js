'use strict';
// Polling loop and in-memory state management for PR Dashboard.

const { fetchDashboardData, fetchGoneNodes } = require('./github');
const { diff, goneEvents } = require('./events');
const { createNotifier } = require('./notify');

function createDashboard(config, deps = {}) {
  const fetchData = deps.fetchDashboardData || fetchDashboardData;
  const fetchGone = deps.fetchGoneNodes || fetchGoneNodes;
  const logger = deps.logger || console;
  const notifier = deps.notifier || createNotifier({ logger });
  const dashboardUrl = `http://localhost:${config.port}/`;

  let state = {
    viewer: null,
    mine: [],
    review: [],
    reReview: [],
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
    try {
      const { viewer, rateLimit, mine, review, reReview } = await fetchData(config.filter);
      const events = diff(snapshot, { mine, review, reReview }, config.lang);
      if (snapshot) events.push(...(await lookupGone(snapshot, mine, viewer.login)));

      snapshot = {
        mine: new Map(mine.map((p) => [p.url, p])),
        review: new Set(review.map((p) => p.url)),
        reReview: new Set(reReview.map((p) => p.url)),
      };

      state = {
        ...state,
        viewer,
        mine,
        review,
        reReview,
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
    start,
    stop,
  };
}

module.exports = { createDashboard };
