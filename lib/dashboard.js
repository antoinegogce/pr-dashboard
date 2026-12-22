'use strict';
// Polling loop and in-memory state management for PR Dashboard.

const fs = require('node:fs');
const path = require('node:path');
const { fetchDashboardData, fetchFollowingPrs, fetchGoneNodes, fetchMergedDigest } = require('./github');
const { DIGEST_PERIODS, computeDateRange, resolveDigestFilter } = require('./digest');
const { createDigestSummarizer } = require('./digest-ai');
const { diff, goneEvents, settleMergeability } = require('./events');
const { createNotifier } = require('./notify');
const {
  normalizeLogin,
  saveFollowing,
  saveConfigPatch,
  validateSettingsUpdate,
  resolveActionAi,
  detectLang,
  MAX_FOLLOWING,
} = require('./config');
const { IDE_SPECS, GH_ACTIONS, createRepoResolver, launchAction } = require('./actions');
const { EMPTY_UPDATE } = require('./updater');

const LOW_QUOTA_THRESHOLD = 200;
const MAX_BACKOFF_FACTOR = 8;
// After a network failure (typically a laptop waking up), retry sooner than the normal interval.
const NETWORK_RETRY_SECONDS = 15;
const NETWORK_ERROR_CODES = new Set(['gh-network', 'gh-timeout']);
const MAX_EVENTS = 50;
const DEFAULT_DIGEST_TTL_MS = 30 * 60 * 1000;

function readPersistedEvents(eventsFile) {
  if (!eventsFile || !fs.existsSync(eventsFile)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(eventsFile, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e === 'object'
        && typeof e.at === 'string'
        && typeof e.kind === 'string'
        && typeof e.url === 'string'
        && typeof e.repo === 'string'
        && Number.isInteger(e.number)
        && typeof e.title === 'string'
        && typeof e.message === 'string')
      .slice(0, MAX_EVENTS);
  } catch {
    return [];
  }
}

function writePersistedEvents(eventsFile, events) {
  if (!eventsFile) return;
  try {
    fs.mkdirSync(path.dirname(eventsFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      eventsFile,
      `${JSON.stringify((events || []).slice(0, MAX_EVENTS), null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  } catch {
    // Best-effort persistence
  }
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function createDashboard(config, deps = {}) {
  const fetchData = deps.fetchDashboardData || fetchDashboardData;
  const fetchFollowing = deps.fetchFollowingPrs || fetchFollowingPrs;
  const fetchGone = deps.fetchGoneNodes || fetchGoneNodes;
  const fetchDigest = deps.fetchMergedDigest || fetchMergedDigest;
  const digestTtlMs = deps.digestTtlMs ?? DEFAULT_DIGEST_TTL_MS;
  const nowFn = deps.now || Date.now;
  const persistFollowing = deps.saveFollowing || saveFollowing;
  const persistSettings = deps.saveConfigPatch || saveConfigPatch;
  const resolver = deps.resolver || createRepoResolver(config);
  const actionLauncher = deps.launchAction || launchAction;
  const configFile = deps.configFile || null;
  const eventsFile = deps.eventsFile !== undefined
    ? deps.eventsFile
    : (configFile ? path.join(path.dirname(configFile), 'events.json') : null);
  const summarizer = deps.summarizer || createDigestSummarizer({
    dataDir: configFile ? path.dirname(configFile) : undefined,
    now: nowFn,
  });
  const logger = deps.logger || console;
  const notifier = deps.notifier || createNotifier({ logger });
  const dashboardUrl = `http://localhost:${config.port}/`;

  let configuredLang = null;
  if (configFile && fs.existsSync(configFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (parsed && typeof parsed.lang === 'string') configuredLang = parsed.lang;
    } catch { /* ignore */ }
  }

  let following = [...(config.following || [])];
  let followingVersion = 0;
  let backoffFactor = 1;
  let nextPollSeconds = config.pollSeconds;
  let networkFailures = 0;

  // 15s, 30s, 60s... up to the normal interval, and never faster than a rate-limit backoff.
  function nextDelaySeconds() {
    if (!networkFailures || backoffFactor > 1) return nextPollSeconds;
    return Math.min(NETWORK_RETRY_SECONDS * 2 ** (networkFailures - 1), nextPollSeconds);
  }

  function buildCapabilities(mine, review, reReview, followingPrs) {
    const ide = config.ide || null;
    const actionAi = resolveActionAi(config);
    const claude = actionAi !== 'off';
    const localRepos = (ide || claude)
      ? resolver.listAvailable([...mine, ...review, ...reReview, ...followingPrs].map((p) => p.repo))
      : [];
    return {
      ide,
      ideLabel: ide ? (IDE_SPECS[ide]?.label || ide) : null,
      claude,
      actionAi,
      ghActions: Boolean(config.ghActions),
      localRepos,
    };
  }

  function emptyDigestSummary() {
    const activeFilter = resolveDigestFilter(config);
    const range = computeDateRange('last-workday', new Date(nowFn()));
    return {
      configured: Boolean(activeFilter),
      filter: activeFilter,
      period: 'last-workday',
      from: range.from,
      to: range.to,
      humanCount: null,
      botCount: null,
      fetchedAt: null,
      error: null,
    };
  }

  let state = {
    viewer: null,
    mine: [],
    review: [],
    reReview: [],
    following: [...following],
    followingPrs: [],
    followingTotal: 0,
    events: readPersistedEvents(eventsFile),
    capabilities: buildCapabilities([], [], [], []),
    digestSummary: emptyDigestSummary(),
    update: { ...EMPTY_UPDATE },
    updatedAt: null,
    error: null,
    rateLimit: null,
    pollSeconds: config.pollSeconds,
    staleDays: config.staleDays,
    ticketUrlTemplate: config.ticketUrlTemplate || '',
    lang: config.lang,
  };

  const digestCache = new Map();
  const digestInflight = new Map();
  let digestGeneration = 0;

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
    const activeFilter = config.filter;
    try {
      const {
        viewer, rateLimit, mine: fetchedMine, review, reReview,
        followingPrs = [], followingTotal = null, followingError = null,
      } = await fetchData(activeFilter, { following: activeFollowing });
      const { mine, unsettled } = settleMergeability(snapshot, fetchedMine);
      if (followingError) {
        logger.error(`[${new Date().toISOString()}] [following] ${followingError}`);
      }
      const events = diff(snapshot, { mine, review, reReview }, config.lang);
      if (snapshot) events.push(...(await lookupGone(snapshot, mine, viewer.login)));

      // The filter changed meanwhile: drop these results, updateSettings() polls again.
      if (config.filter !== activeFilter) return;

      snapshot = {
        unsettled,
        mine: new Map(mine.map((p) => [p.url, p])),
        review: new Set(review.map((p) => p.url)),
        reReview: new Set(reReview.map((p) => p.url)),
      };

      // Reset rate-limit backoff on success, or throttle gently when quota is low.
      backoffFactor = 1;
      networkFailures = 0;
      const lowQuota = typeof rateLimit?.remaining === 'number' && rateLimit.remaining < LOW_QUOTA_THRESHOLD;
      nextPollSeconds = lowQuota ? Math.max(config.pollSeconds * 2, 300) : config.pollSeconds;

      // If `following` changed while this poll was running, or its query failed transiently,
      // keep the last known following data rather than wiping it out.
      const useFetchedFollowing = followingVersion === versionAtStart && Array.isArray(followingPrs);
      const nextFollowingPrs = useFetchedFollowing ? followingPrs : state.followingPrs;

      const nextEvents = [...events, ...state.events].slice(0, MAX_EVENTS);
      state = {
        ...state,
        viewer,
        mine,
        review,
        reReview,
        following: [...following],
        followingPrs: nextFollowingPrs,
        followingTotal: useFetchedFollowing ? (followingTotal ?? followingPrs.length) : state.followingTotal,
        capabilities: buildCapabilities(mine, review, reReview, nextFollowingPrs),
        events: nextEvents,
        rateLimit,
        pollSeconds: nextPollSeconds,
        updatedAt: new Date().toISOString(),
        error: null,
      };

      if (events.length && eventsFile) {
        writePersistedEvents(eventsFile, nextEvents);
      }

      for (const e of events) logger.log(`[${e.at}] ${e.repo}#${e.number} — ${e.message}`);
      if (events.length && config.notify) {
        notifier.notifyEvents(events, { dashboardUrl, lang: config.lang });
      }
    } catch (e) {
      if (e?.code === 'gh-rate-limit') {
        backoffFactor = Math.min(backoffFactor * 2, MAX_BACKOFF_FACTOR);
        nextPollSeconds = Math.min(config.pollSeconds * backoffFactor, 3600);
      }
      networkFailures = NETWORK_ERROR_CODES.has(e?.code) ? networkFailures + 1 : 0;
      state = { ...state, pollSeconds: nextDelaySeconds(), error: e.message };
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
      if (configFile) persistFollowing(configFile, nextList);
      following = nextList;
      const version = ++followingVersion;

      // Fetch only the lightweight following query directly, and update `state` atomically
      // once PRs arrive so GET /api/state never exposes a half-loaded empty list.
      try {
        const { prs, total } = await fetchFollowing(config.filter, nextList);
        if (version === followingVersion) {
          state = {
            ...state,
            following: [...following],
            followingPrs: prs,
            followingTotal: total ?? prs.length,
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
        const nextList = following.filter((u) => u !== login);
        if (configFile) persistFollowing(configFile, nextList);
        following = nextList;
        followingVersion += 1;
        const remaining = new Set(following);
        const nextFollowingPrs = state.followingPrs.filter((p) => remaining.has(String(p.author || '').toLowerCase()));
        state = {
          ...state,
          following: [...following],
          followingPrs: nextFollowingPrs,
          followingTotal: nextFollowingPrs.length, // exact total comes with the next poll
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
    const pr = GH_ACTIONS.has(action)
      ? state.mine.find((p) => p.url === prUrl)
      : allPrs.find((p) => p.url === prUrl);
    if (!pr) {
      if (GH_ACTIONS.has(action) && allPrs.some((p) => p.url === prUrl)) {
        throw httpError(400, 'GitHub quick actions are only allowed on your own PRs');
      }
      throw httpError(404, 'PR not found in current dashboard state');
    }
    try {
      const result = await actionLauncher({ action, pr, config, resolver });
      if (GH_ACTIONS.has(action)) {
        setTimeout(() => { if (!stopped) poll(); }, 1800).unref();
      }
      return result;
    } catch (e) {
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
  }

  function filterDigestPrs(prs, { localSet = null, localOnly = false, defaultBranchOnly = true } = {}) {
    let list = prs || [];
    if (defaultBranchOnly) list = list.filter((p) => p.isDefaultBranch !== false);
    if (localOnly && localSet && localSet.size) list = list.filter((p) => localSet.has(p.repo));
    return list;
  }

  function formatDigestResponse(data, activeFilter) {
    const prs = data.prs || [];
    const localRepos = resolver.listAvailable(prs.map((p) => p.repo));
    const provider = config.digestAi || 'off';
    const localSet = new Set(localRepos);
    const lookup = (localOnly, defaultBranchOnly) => {
      if (provider === 'off') return null;
      if (localOnly && !localSet.size) return null;
      return summarizer.getCached({
        prs: filterDigestPrs(prs, { localSet, localOnly, defaultBranchOnly }),
        from: data.from,
        to: data.to,
        filter: activeFilter,
        localOnly,
        defaultBranchOnly,
        lang: config.lang,
        provider,
      });
    };
    const cachedSummaries = {
      'all:default': lookup(false, true),
      'local:default': lookup(true, true),
      'all:any': lookup(false, false),
      'local:any': lookup(true, false),
    };

    return {
      configured: true,
      filter: activeFilter,
      period: data.period,
      from: data.from,
      to: data.to,
      totalCount: data.totalCount ?? prs.length,
      truncated: Boolean(data.truncated),
      prs,
      localRepos,
      aiProvider: provider,
      cachedSummaries,
      fetchedAt: data.fetchedAt,
      error: null,
    };
  }

  async function loadDigest({ period = 'last-workday', force = false } = {}) {
    const p = period || 'last-workday';
    if (!DIGEST_PERIODS.includes(p)) {
      throw httpError(400, `Invalid digest period "${p}" (expected ${DIGEST_PERIODS.join(', ')})`);
    }
    const activeFilter = resolveDigestFilter(config);
    const range = computeDateRange(p, new Date(nowFn()));
    if (!activeFilter) {
      if (p === 'last-workday') {
        state = { ...state, digestSummary: emptyDigestSummary() };
      }
      return {
        configured: false,
        filter: '',
        period: range.period,
        from: range.from,
        to: range.to,
        totalCount: 0,
        truncated: false,
        prs: [],
        localRepos: [],
        aiProvider: config.digestAi || 'off',
        cachedSummaries: { all: null, local: null },
        fetchedAt: null,
        error: null,
      };
    }

    const cacheKey = `${activeFilter}|${range.period}|${range.queryValue}`;
    const cached = digestCache.get(cacheKey);
    if (!force && cached && (nowFn() - cached.cachedAt) < digestTtlMs) {
      return formatDigestResponse(cached.data, activeFilter);
    }

    if (digestInflight.has(cacheKey)) {
      return digestInflight.get(cacheKey);
    }

    const gen = digestGeneration;
    const job = (async () => {
      try {
        const data = await fetchDigest(activeFilter, { period: p, now: new Date(nowFn()) });
        if (gen === digestGeneration) {
          digestCache.set(cacheKey, { data, cachedAt: nowFn() });
          if (p === 'last-workday') {
            const defaultPrs = data.prs.filter((pr) => pr.isDefaultBranch !== false);
            const humanCount = defaultPrs.filter((pr) => !pr.isBot).length;
            const botCount = defaultPrs.length - humanCount;
            state = {
              ...state,
              digestSummary: {
                configured: true,
                filter: activeFilter,
                period: 'last-workday',
                from: data.from,
                to: data.to,
                humanCount,
                botCount,
                fetchedAt: data.fetchedAt,
                error: null,
              },
            };
          }
        }
        return formatDigestResponse(data, activeFilter);
      } catch (e) {
        logger.error(`[${new Date().toISOString()}] [digest] ${e.message}`);
        if (gen === digestGeneration && p === 'last-workday') {
          state = {
            ...state,
            digestSummary: {
              ...state.digestSummary,
              configured: true,
              filter: activeFilter,
              from: range.from,
              to: range.to,
              error: e.message,
            },
          };
        }
        if (cached) {
          return { ...formatDigestResponse(cached.data, activeFilter), error: e.message };
        }
        return {
          configured: true,
          filter: activeFilter,
          period: range.period,
          from: range.from,
          to: range.to,
          totalCount: 0,
          truncated: false,
          prs: [],
          localRepos: [],
          fetchedAt: null,
          error: e.message,
        };
      } finally {
        digestInflight.delete(cacheKey);
      }
    })();

    digestInflight.set(cacheKey, job);
    return job;
  }

  function getDigest({ period = 'last-workday' } = {}) {
    return loadDigest({ period, force: false });
  }

  function refreshDigest({ period = 'last-workday' } = {}) {
    return loadDigest({ period, force: true });
  }

  async function summarizeDigest({ period = 'last-workday', localOnly = false, defaultBranchOnly = true, force = false } = {}) {
    const p = period || 'last-workday';
    if (!DIGEST_PERIODS.includes(p)) {
      throw httpError(400, `Invalid digest period "${p}" (expected ${DIGEST_PERIODS.join(', ')})`);
    }
    const provider = config.digestAi || 'off';
    if (provider === 'off') {
      throw httpError(400, 'AI press review is disabled (select Claude Code or Cursor Agent in Settings)');
    }
    const digest = await loadDigest({ period: p, force: false });
    if (!digest.configured) {
      throw httpError(400, 'Daily digest scope is not configured');
    }
    if (digest.error && !digest.prs.length) {
      return { summary: null, error: digest.error, errorCode: 'digest-failed' };
    }
    const localSet = new Set(digest.localRepos || []);
    const applyLocal = Boolean(localOnly && localSet.size > 0);
    const applyDefaultBranch = defaultBranchOnly !== false;
    const scopedPrs = filterDigestPrs(digest.prs, {
      localSet,
      localOnly: applyLocal,
      defaultBranchOnly: applyDefaultBranch,
    });
    const botsCount = scopedPrs.filter((pr) => pr.isBot).length;

    try {
      const summary = await summarizer.summarize({
        prs: scopedPrs,
        botsCount,
        from: digest.from,
        to: digest.to,
        filter: digest.filter,
        localOnly: applyLocal,
        defaultBranchOnly: applyDefaultBranch,
        lang: config.lang,
        provider,
        force: Boolean(force),
      });
      return { summary, error: null, errorCode: null };
    } catch (e) {
      if (e.statusCode === 400) throw e;
      logger.error(`[${new Date().toISOString()}] [digest-ai] ${e.message}`);
      return { summary: null, error: e.message, errorCode: e.code || 'ai-failed' };
    }
  }

  async function loop() {
    await poll();
    if (!stopped && resolveDigestFilter(config)) {
      loadDigest({ period: 'last-workday', force: false }).catch(() => {});
    }
    if (!stopped) {
      timer = setTimeout(loop, nextDelaySeconds() * 1000);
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

  function getSettings() {
    return {
      demo: false,
      pollSeconds: config.pollSeconds,
      staleDays: config.staleDays,
      notify: Boolean(config.notify),
      filter: config.filter || '',
      digestFilter: config.digestFilter || '',
      digestAi: config.digestAi || 'off',
      ticketUrlTemplate: config.ticketUrlTemplate || '',
      lang: configuredLang || 'auto',
      ide: config.ide || '',
      claude: resolveActionAi(config) !== 'off',
      actionAi: resolveActionAi(config),
      ghActions: Boolean(config.ghActions),
      reposDirs: [...(config.reposDirs || [])],
      detectedReposCount: typeof resolver.count === 'function' ? resolver.count() : 0,
      ideOptions: Object.entries(IDE_SPECS).map(([id, spec]) => ({ id, label: spec.label })),
    };
  }

  async function updateSettings(input) {
    const patch = validateSettingsUpdate(input);
    // Save first: if the file cannot be written, nothing must look applied.
    if (configFile) persistSettings(configFile, patch);

    const prevFilter = config.filter;
    const prevDigestFilter = resolveDigestFilter(config);
    const prevPoll = config.pollSeconds;

    if ('pollSeconds' in patch) {
      config.pollSeconds = patch.pollSeconds;
      if (backoffFactor === 1) nextPollSeconds = config.pollSeconds;
    }
    if ('staleDays' in patch) config.staleDays = patch.staleDays;
    if ('notify' in patch) config.notify = patch.notify;
    if ('filter' in patch) config.filter = patch.filter;
    if ('digestFilter' in patch) config.digestFilter = patch.digestFilter;
    if ('digestAi' in patch) config.digestAi = patch.digestAi;
    if ('lang' in patch) {
      configuredLang = patch.lang;
      config.lang = patch.lang || detectLang();
    }
    if ('ide' in patch) config.ide = patch.ide;
    if ('claude' in patch) {
      config.claude = patch.claude;
      if (!('actionAi' in patch)) config.actionAi = patch.claude ? 'claude' : 'off';
    }
    if ('actionAi' in patch) {
      config.actionAi = patch.actionAi;
      config.claude = patch.actionAi === 'claude';
    }
    if ('ghActions' in patch) config.ghActions = patch.ghActions;
    if ('ticketUrlTemplate' in patch) config.ticketUrlTemplate = patch.ticketUrlTemplate;
    if ('reposDirs' in patch) {
      config.reposDirs = patch.reposDirs;
      resolver.invalidate?.();
    }

    const nextDigestFilter = resolveDigestFilter(config);
    const digestChanged = nextDigestFilter !== prevDigestFilter;
    if (digestChanged) {
      digestGeneration += 1;
      digestCache.clear();
    }

    state = {
      ...state,
      pollSeconds: nextPollSeconds,
      staleDays: config.staleDays,
      ticketUrlTemplate: config.ticketUrlTemplate || '',
      lang: config.lang,
      digestSummary: digestChanged ? emptyDigestSummary() : state.digestSummary,
      capabilities: buildCapabilities(state.mine, state.review, state.reReview, state.followingPrs),
    };

    if ('pollSeconds' in patch && patch.pollSeconds !== prevPoll && timer && !stopped) {
      clearTimeout(timer);
      timer = setTimeout(loop, nextPollSeconds * 1000);
    }

    if (config.filter !== prevFilter) {
      // PRs entering the new filter are not news: record a fresh baseline without notifying.
      snapshot = null;
      // A poll already in flight still uses the previous filter, so wait for it before polling.
      if (inflight) await inflight;
      await poll();
    }

    if (digestChanged && nextDigestFilter) {
      loadDigest({ period: 'last-workday', force: true }).catch(() => {});
    }

    return { settings: getSettings(), state };
  }

  function setUpdateInfo(update) {
    state = { ...state, update: update ? { ...update } : { ...EMPTY_UPDATE } };
  }

  return {
    getState: () => state,
    getSettings,
    updateSettings,
    poll,
    getDigest,
    refreshDigest,
    summarizeDigest,
    updateFollowing,
    runAction,
    setUpdateInfo,
    start,
    stop,
  };
}

module.exports = { createDashboard };
