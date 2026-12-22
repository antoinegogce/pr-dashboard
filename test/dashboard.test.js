'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDashboard } = require('../lib/dashboard');

function makePr(author, i = 1) {
  return {
    id: `PR_${author}_${i}`,
    url: `https://example.com/acme/web-app/pull/${i}`,
    number: i,
    title: `PR by ${author}`,
    repo: 'acme/web-app',
    author,
    updatedAt: '2026-01-02T10:00:00Z',
  };
}

describe('dashboard following management', () => {
  it('adds and removes followed users, persists to config.json, and fetches PRs immediately', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-dash-'));
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({ port: 4747 }), 'utf8');

    const seenFollowing = [];
    const fetchFollowingPrs = async (_filter, following) => {
      seenFollowing.push([...following]);
      return { prs: following.map((author, i) => makePr(author, i + 1)), total: following.length };
    };
    const fetchDashboardData = async (_filter, { following }) => ({
      viewer: { login: 'alex', avatarUrl: null },
      rateLimit: { cost: 1, remaining: 4999 },
      mine: [],
      review: [],
      reReview: [],
      followingPrs: (await fetchFollowingPrs(_filter, following)).prs,
    });

    try {
      const dash = createDashboard(
        { port: 4747, pollSeconds: 60, staleDays: 3, notify: false, filter: '', lang: 'en', following: [] },
        { fetchDashboardData, fetchFollowingPrs, configFile, logger: { log() {}, error() {} } },
      );

      await dash.poll();
      assert.deepEqual(dash.getState().following, []);
      assert.deepEqual(dash.getState().followingPrs, []);

      // Add @Alice
      const added = await dash.updateFollowing({ action: 'add', login: ' @Alice ' });
      assert.deepEqual(added.following, ['alice']);
      assert.equal(added.followingPrs.length, 1);
      assert.equal(added.followingPrs[0].author, 'alice');
      assert.deepEqual(seenFollowing.at(-1), ['alice']);
      assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), { port: 4747, following: ['alice'] });

      // Invalid username rejects with 400 and does not touch config
      await assert.rejects(
        () => dash.updateFollowing({ action: 'add', login: 'alice org:bad' }),
        (err) => err.statusCode === 400,
      );

      // Remove alice
      const removed = await dash.updateFollowing({ action: 'remove', login: 'alice' });
      assert.deepEqual(removed.following, []);
      assert.deepEqual(removed.followingPrs, []);
      assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), { port: 4747, following: [] });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('updates state atomically on add and prevents an older in-flight poll from clobbering followingPrs', async () => {
    let releaseSlowPoll;
    const slowPollStarted = new Promise((resolve) => {
      releaseSlowPoll = resolve;
    });
    let resolveSlowPoll;
    const slowPollGate = new Promise((resolve) => {
      resolveSlowPoll = resolve;
    });

    let releaseFollowFetch;
    const followFetchGate = new Promise((resolve) => {
      releaseFollowFetch = resolve;
    });

    const fetchDashboardData = async () => {
      releaseSlowPoll();
      await slowPollGate;
      return {
        viewer: { login: 'alex', avatarUrl: null },
        rateLimit: { cost: 1, remaining: 4999 },
        mine: [],
        review: [],
        reReview: [],
        followingPrs: [], // stale result from before @alice was added
      };
    };

    const fetchFollowingPrs = async (_filter, following) => {
      await followFetchGate;
      return { prs: following.map((author, i) => makePr(author, i + 10)), total: following.length };
    };

    const dash = createDashboard(
      { port: 4747, pollSeconds: 60, staleDays: 3, notify: false, filter: '', lang: 'en', following: [] },
      { fetchDashboardData, fetchFollowingPrs, logger: { log() {}, error() {} } },
    );

    const pollPromise = dash.poll();
    await slowPollStarted;

    // Start adding @alice while the slow background poll is in flight
    const addPromise = dash.updateFollowing({ action: 'add', login: '@alice' });

    // Before fetchFollowingPrs finishes, state must NOT expose following=['alice'] with followingPrs=[]
    assert.deepEqual(dash.getState().following, []);
    assert.deepEqual(dash.getState().followingPrs, []);

    // Complete fetchFollowingPrs -> PRs appear immediately
    releaseFollowFetch();
    const afterAdd = await addPromise;
    assert.deepEqual(afterAdd.following, ['alice']);
    assert.equal(afterAdd.followingPrs.length, 1);
    assert.equal(afterAdd.followingPrs[0].author, 'alice');

    // Now the older slow poll finishes -> it must NOT wipe out alice's PRs
    resolveSlowPoll();
    await pollPromise;
    assert.deepEqual(dash.getState().following, ['alice']);
    assert.equal(dash.getState().followingPrs.length, 1);
    assert.equal(dash.getState().followingPrs[0].author, 'alice');
  });

  it('backs off polling on gh-rate-limit, throttles on low quota, and resets on healthy poll', async () => {
    let mode = 'rate-limit';
    const fetchDashboardData = async () => {
      if (mode === 'rate-limit') {
        const err = new Error('API rate limit exceeded');
        err.code = 'gh-rate-limit';
        throw err;
      }
      return {
        viewer: { login: 'alex', avatarUrl: null },
        rateLimit: { cost: 4, remaining: mode === 'low' ? 120 : 4800 },
        mine: [],
        review: [],
        reReview: [],
        followingPrs: [],
      };
    };

    const dash = createDashboard(
      { port: 4747, pollSeconds: 120, staleDays: 3, notify: false, filter: '', lang: 'en', following: [] },
      { fetchDashboardData, logger: { log() {}, error() {} } },
    );

    await dash.poll();
    assert.equal(dash.getState().pollSeconds, 240); // 120 * 2
    await dash.poll();
    assert.equal(dash.getState().pollSeconds, 480); // 120 * 4

    mode = 'low';
    await dash.poll();
    assert.equal(dash.getState().pollSeconds, 300); // max(120 * 2, 300) when remaining < 200

    mode = 'ok';
    await dash.poll();
    assert.equal(dash.getState().pollSeconds, 120); // back to normal
  });

  it('validates PR membership in runAction and exposes capabilities without local paths', async () => {
    const pr = makePr('alice', 42);
    const launched = [];
    const dash = createDashboard(
      { port: 4747, pollSeconds: 120, staleDays: 3, notify: false, filter: '', lang: 'en', following: [], ide: 'cursor', claude: true },
      {
        fetchDashboardData: async () => ({
          viewer: { login: 'alex', avatarUrl: null },
          rateLimit: { cost: 1, remaining: 4999 },
          mine: [],
          review: [pr],
          reReview: [],
          followingPrs: [],
        }),
        resolver: {
          resolve: (r) => (r === 'acme/web-app' ? '/fake/local/web-app' : null),
          listAvailable: (repos) => repos.filter((r) => r === 'acme/web-app'),
        },
        launchAction: (args) => {
          launched.push(args);
          return { ok: true, action: args.action };
        },
        logger: { log() {}, error() {} },
      },
    );

    await dash.poll();
    assert.deepEqual(dash.getState().capabilities, {
      ide: 'cursor',
      ideLabel: 'Cursor',
      claude: true,
      actionAi: 'claude',
      ghActions: false,
      localRepos: ['acme/web-app'],
    });
    assert.ok(!JSON.stringify(dash.getState()).includes('/fake/local/web-app'));

    await assert.rejects(
      () => dash.runAction({ action: 'open-ide', prUrl: 'https://example.com/acme/web-app/pull/999' }),
      (err) => err.statusCode === 404,
    );

    // GitHub quick actions are rejected on PRs that are not in state.mine (e.g. review PRs)
    await assert.rejects(
      () => dash.runAction({ action: 'gh-ready', prUrl: pr.url }),
      (err) => err.statusCode === 400 && /own PRs/i.test(err.message),
    );

    const res = await dash.runAction({ action: 'open-ide', prUrl: pr.url });
    assert.deepEqual(res, { ok: true, action: 'open-ide' });
    assert.equal(launched.length, 1);
    assert.equal(launched[0].pr.url, pr.url);
  });

  it('updates settings live, invalidates repo cache, persists to config.json, and re-polls on filter change', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-set-'));
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({ port: 4747, following: ['alice'] }), 'utf8');

    let invalidated = 0;
    const seenFilters = [];
    const fetchDashboardData = async (filter) => {
      seenFilters.push(filter);
      return {
        viewer: { login: 'alex', avatarUrl: null },
        rateLimit: { cost: 1, remaining: 4999 },
        mine: [],
        review: [],
        reReview: [],
        followingPrs: [],
      };
    };

    try {
      const dash = createDashboard(
        { port: 4747, pollSeconds: 120, staleDays: 3, notify: true, filter: '', lang: 'en', following: ['alice'], ide: null, claude: false, reposDirs: [] },
        {
          fetchDashboardData,
          configFile,
          resolver: {
            resolve: () => null,
            listAvailable: () => [],
            count: () => 4,
            invalidate: () => { invalidated += 1; },
          },
          logger: { log() {}, error() {} },
        },
      );

      assert.equal(dash.getSettings().detectedReposCount, 4);
      const out = await dash.updateSettings({
        pollSeconds: 180,
        staleDays: 7,
        notify: false,
        filter: 'org:acme',
        lang: 'fr',
        ide: 'cursor',
        claude: true,
        reposDirs: ['~/dev'],
      });
      assert.equal(invalidated, 1);
      assert.deepEqual(seenFilters, ['org:acme']);
      assert.equal(out.state.pollSeconds, 180);
      assert.equal(out.state.staleDays, 7);
      assert.equal(out.state.lang, 'fr');
      assert.equal(out.state.capabilities.ide, 'cursor');
      assert.equal(out.state.capabilities.claude, true);
      const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      assert.equal(saved.port, 4747);
      assert.deepEqual(saved.following, ['alice']);
      assert.equal(saved.ide, 'cursor');
      assert.equal(saved.pollSeconds, 180);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists recent activity events to events.json and reloads them on startup', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-evt-'));
    const configFile = path.join(dir, 'config.json');
    const eventsFile = path.join(dir, 'events.json');
    fs.writeFileSync(configFile, JSON.stringify({ port: 4747 }), 'utf8');

    let step = 0;
    const fetchDashboardData = async () => {
      step += 1;
      const reviewPr = makePr('alice', 77);
      return {
        viewer: { login: 'alex', avatarUrl: null },
        rateLimit: { cost: 1, remaining: 4999 },
        mine: [],
        review: step === 1 ? [] : [reviewPr],
        reReview: [],
        followingPrs: [],
      };
    };

    try {
      const dash1 = createDashboard(
        { port: 4747, pollSeconds: 120, staleDays: 3, notify: false, filter: '', lang: 'en', following: [] },
        { fetchDashboardData, configFile, logger: { log() {}, error() {} } },
      );
      await dash1.poll(); // baseline
      await dash1.poll(); // triggers 1 review event
      assert.equal(dash1.getState().events.length, 1);
      assert.ok(fs.existsSync(eventsFile));

      const dash2 = createDashboard(
        { port: 4747, pollSeconds: 120, staleDays: 3, notify: false, filter: '', lang: 'en', following: [] },
        { fetchDashboardData, configFile, logger: { log() {}, error() {} } },
      );
      assert.equal(dash2.getState().events.length, 1);
      assert.equal(dash2.getState().events[0].number, 77);
      assert.equal(dash2.getState().events[0].kind, 'review');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const silent = { log() {}, error() {} };
  const baseConfig = (extra = {}) => ({ port: 4747, pollSeconds: 120, staleDays: 3, notify: true, filter: '', lang: 'en', following: [], ...extra });
  const baseData = (extra = {}) => ({
    viewer: { login: 'alex', avatarUrl: null }, rateLimit: { cost: 1, remaining: 4999 }, mine: [], review: [], reReview: [], followingPrs: [], ...extra,
  });

  it('keeps a PR ready, without notifying again, while GitHub recomputes mergeability', async () => {
    const notified = [];
    const mine = (mergeable, mergeState, category) => [{
      ...makePr('alex', 5), headOid: 'sha-1', ci: 'SUCCESS', isDraft: false, reviewDecision: 'APPROVED', unresolved: 0, failedChecks: [], reasons: [], mergeable, mergeState, category,
    }];
    const clean = mine('MERGEABLE', 'CLEAN', 'ready');
    const unknown = mine('UNKNOWN', 'UNKNOWN', 'waiting');
    const polls = [unknown, clean, unknown, unknown, clean];
    const dash = createDashboard(baseConfig(), {
      fetchDashboardData: async () => baseData({ mine: polls.shift() }),
      notifier: { notifyEvents: (events) => notified.push(...events.map((e) => e.message)) },
      logger: silent,
    });
    const categories = [];
    while (polls.length) {
      await dash.poll();
      categories.push(dash.getState().mine[0].category);
    }
    assert.deepEqual(categories, ['waiting', 'ready', 'ready', 'ready', 'ready']);
    assert.deepEqual(notified, []);
  });

  it('does not notify PRs that only appear because the filter changed', async () => {
    const notified = [];
    let extra = [];
    const dash = createDashboard(baseConfig({ filter: 'org:acme' }), {
      fetchDashboardData: async (filter) => baseData({ review: filter ? [] : [makePr('alice', 1), makePr('bob', 2), ...extra] }),
      notifier: { notifyEvents: (events) => notified.push(...events.map((e) => e.number)) },
      logger: silent,
    });
    await dash.poll();
    const { state } = await dash.updateSettings({ filter: '' });
    assert.equal(state.review.length, 2);
    assert.deepEqual(notified, []);

    extra = [makePr('carol', 3)];
    await dash.poll();
    assert.deepEqual(notified, [3]);
  });

  it('applies a filter changed while a poll is in flight', async () => {
    const seenFilters = [];
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const dash = createDashboard(baseConfig({ filter: 'org:old' }), {
      fetchDashboardData: async (filter) => {
        seenFilters.push(filter);
        await gate;
        return baseData({ review: [makePr(filter === 'org:new' ? 'bob' : 'alice', 1)] });
      },
      notifier: { notifyEvents() { throw new Error('unexpected notification'); } },
      logger: silent,
    });
    const slowPoll = dash.poll();
    const saving = dash.updateSettings({ filter: 'org:new' });
    release();
    const [, { state }] = await Promise.all([slowPoll, saving]);
    assert.deepEqual(seenFilters, ['org:old', 'org:new']);
    assert.equal(state.review[0].author, 'bob');
  });

  it('retries sooner after a network failure, without outpacing a rate-limit backoff', async () => {
    let code = 'gh-network';
    const dash = createDashboard(baseConfig(), {
      fetchDashboardData: async () => {
        if (code) throw Object.assign(new Error(code), { code });
        return baseData();
      },
      logger: silent,
    });
    const nextDelay = async () => { await dash.poll(); return dash.getState().pollSeconds; };
    assert.deepEqual([await nextDelay(), await nextDelay(), await nextDelay(), await nextDelay(), await nextDelay()], [15, 30, 60, 120, 120]);
    code = null;
    assert.equal(await nextDelay(), 120);
    code = 'gh-timeout';
    assert.equal(await nextDelay(), 15);
    code = 'gh-failed';
    assert.equal(await nextDelay(), 120);
    code = 'gh-rate-limit';
    assert.equal(await nextDelay(), 240);
    code = 'gh-network';
    assert.equal(await nextDelay(), 240);
  });

  it('applies nothing when the config file cannot be saved', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-bad-'));
    const configFile = path.join(dir, 'config.json');
    const broken = '{ "filter": "org:acme", }';
    fs.writeFileSync(configFile, broken, 'utf8');
    try {
      const dash = createDashboard(baseConfig({ following: ['alice'] }), {
        fetchDashboardData: async () => baseData(), fetchFollowingPrs: async () => ({ prs: [], total: 0 }), configFile, logger: silent,
      });
      const refused = (err) => err.statusCode === 409;
      await assert.rejects(() => dash.updateSettings({ staleDays: 9 }), refused);
      await assert.rejects(() => dash.updateFollowing({ action: 'add', login: 'bob' }), refused);
      await assert.rejects(() => dash.updateFollowing({ action: 'remove', login: 'alice' }), refused);
      await dash.poll();
      assert.equal(dash.getSettings().staleDays, 3);
      assert.deepEqual(dash.getState().following, ['alice']);
      assert.equal(fs.readFileSync(configFile, 'utf8'), broken);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes how many followed PRs exist beyond the loaded ones', async () => {
    const dash = createDashboard(baseConfig({ following: ['alice'] }), {
      fetchDashboardData: async () => baseData({ followingPrs: [makePr('alice', 1)], followingTotal: 130 }),
      logger: silent,
    });
    await dash.poll();
    assert.equal(dash.getState().followingTotal, 130);
  });
});
