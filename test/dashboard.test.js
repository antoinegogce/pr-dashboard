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
      return following.map((author, i) => makePr(author, i + 1));
    };
    const fetchDashboardData = async (_filter, { following }) => ({
      viewer: { login: 'alex', avatarUrl: null },
      rateLimit: { cost: 1, remaining: 4999 },
      mine: [],
      review: [],
      reReview: [],
      followingPrs: await fetchFollowingPrs(_filter, following),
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
      return following.map((author, i) => makePr(author, i + 10));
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
});
