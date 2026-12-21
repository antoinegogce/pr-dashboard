'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  analyze,
  failedChecks,
  normalize,
  needsReReview,
  classifyGhError,
  runGh,
  fetchDashboardData,
} = require('../lib/github');

describe('analyze', () => {
  it('classifies drafts even when reasons exist', () => {
    const res = analyze({
      isDraft: true,
      ci: 'FAILURE',
      mergeable: 'CONFLICTING',
      reviewDecision: 'CHANGES_REQUESTED',
      mergeState: 'BEHIND',
    });
    assert.equal(res.category, 'draft');
    assert.deepEqual(res.reasons, ['ci', 'conflicts', 'changes', 'behind']);
  });

  it('classifies fix with language-independent reason codes', () => {
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'FAILURE', mergeable: 'MERGEABLE', reviewDecision: null, mergeState: 'UNSTABLE' }),
      { category: 'fix', reasons: ['ci'] },
    );
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'ERROR', mergeable: 'CONFLICTING', reviewDecision: 'CHANGES_REQUESTED', mergeState: 'BEHIND' }),
      { category: 'fix', reasons: ['ci', 'conflicts', 'changes', 'behind'] },
    );
  });

  it('classifies ready for CLEAN and HAS_HOOKS', () => {
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'SUCCESS', mergeable: 'MERGEABLE', reviewDecision: 'APPROVED', mergeState: 'CLEAN' }),
      { category: 'ready', reasons: [] },
    );
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'SUCCESS', mergeable: 'MERGEABLE', reviewDecision: 'APPROVED', mergeState: 'HAS_HOOKS' }),
      { category: 'ready', reasons: [] },
    );
  });

  it('classifies ready without mergeState when approved and CI is green or absent (following PRs)', () => {
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'SUCCESS', mergeable: null, reviewDecision: 'APPROVED', mergeState: null }),
      { category: 'ready', reasons: [] },
    );
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'PENDING', mergeable: null, reviewDecision: 'APPROVED', mergeState: null }),
      { category: 'waiting', reasons: [] },
    );
  });

  it('classifies waiting when blocked without fix reasons', () => {
    assert.deepEqual(
      analyze({ isDraft: false, ci: 'PENDING', mergeable: 'MERGEABLE', reviewDecision: 'REVIEW_REQUIRED', mergeState: 'BLOCKED' }),
      { category: 'waiting', reasons: [] },
    );
  });
});

describe('failedChecks', () => {
  it('returns empty array when rollup is missing or not failing', () => {
    assert.deepEqual(failedChecks(null), []);
    assert.deepEqual(failedChecks({ state: 'SUCCESS', contexts: { nodes: [] } }), []);
    assert.deepEqual(failedChecks({ state: 'PENDING', contexts: { nodes: [] } }), []);
  });

  it('extracts failing CheckRuns and StatusContexts with URLs', () => {
    const rollup = {
      state: 'FAILURE',
      contexts: {
        nodes: [
          { __typename: 'CheckRun', name: 'unit-tests', conclusion: 'FAILURE', detailsUrl: 'https://example.com/run/1' },
          { __typename: 'CheckRun', name: 'e2e', conclusion: 'TIMED_OUT', detailsUrl: 'https://example.com/run/2' },
          { __typename: 'CheckRun', name: 'lint', conclusion: 'SUCCESS', detailsUrl: 'https://example.com/run/3' },
          { __typename: 'StatusContext', context: 'ci/deploy', state: 'ERROR', targetUrl: 'https://example.com/status/1' },
        ],
      },
    };
    assert.deepEqual(failedChecks(rollup), [
      { name: 'unit-tests', url: 'https://example.com/run/1' },
      { name: 'e2e', url: 'https://example.com/run/2' },
      { name: 'ci/deploy', url: 'https://example.com/status/1' },
    ]);
  });

  it('deduplicates repeated failures for the same job name', () => {
    const rollup = {
      state: 'FAILURE',
      contexts: {
        nodes: [
          { __typename: 'CheckRun', name: 'build', conclusion: 'FAILURE', detailsUrl: 'https://example.com/run/1' },
          { __typename: 'CheckRun', name: 'build', conclusion: 'CANCELLED', detailsUrl: 'https://example.com/run/2' },
        ],
      },
    };
    assert.deepEqual(failedChecks(rollup), [
      { name: 'build', url: 'https://example.com/run/1' },
    ]);
  });

  it('excludes a job that failed earlier and succeeded on rerun', () => {
    const rollup = {
      state: 'FAILURE',
      contexts: {
        nodes: [
          { __typename: 'CheckRun', name: 'flaky-test', conclusion: 'FAILURE', detailsUrl: 'https://example.com/run/1' },
          { __typename: 'CheckRun', name: 'flaky-test', conclusion: 'SUCCESS', detailsUrl: 'https://example.com/run/2' },
          { __typename: 'StatusContext', context: 'external/check', state: 'FAILURE', targetUrl: 'https://example.com/s/1' },
          { __typename: 'StatusContext', context: 'external/check', state: 'SUCCESS', targetUrl: 'https://example.com/s/2' },
          { __typename: 'CheckRun', name: 'real-failure', conclusion: 'FAILURE', detailsUrl: 'https://example.com/run/3' },
        ],
      },
    };
    assert.deepEqual(failedChecks(rollup), [
      { name: 'real-failure', url: 'https://example.com/run/3' },
    ]);
  });

  it('drops non-http(s) URLs from check runs and status contexts', () => {
    const rollup = {
      state: 'FAILURE',
      contexts: {
        nodes: [
          { __typename: 'CheckRun', name: 'bad-proto', conclusion: 'FAILURE', detailsUrl: 'file:///etc/passwd' },
          { __typename: 'StatusContext', context: 'bad-msdt', state: 'FAILURE', targetUrl: 'ms-msdt:/id' },
          { __typename: 'CheckRun', name: 'bad-js', conclusion: 'FAILURE', detailsUrl: 'javascript:alert(1)' },
          { __typename: 'CheckRun', name: 'good-http', conclusion: 'FAILURE', detailsUrl: 'http://ci.example.com/job/1' },
        ],
      },
    };
    assert.deepEqual(failedChecks(rollup), [
      { name: 'bad-proto', url: null },
      { name: 'bad-msdt', url: null },
      { name: 'bad-js', url: null },
      { name: 'good-http', url: 'http://ci.example.com/job/1' },
    ]);
  });
});

describe('normalize and needsReReview', () => {
  it('normalizes GraphQL PR node and computes needsReReview', () => {
    const node = {
      id: 'PR_1',
      url: 'https://example.com/acme/web-app/pull/10',
      number: 10,
      title: 'APP-142: Improve caching',
      headRefName: 'feat/caching',
      isDraft: false,
      createdAt: '2026-01-01T10:00:00Z',
      updatedAt: '2026-01-02T10:00:00Z',
      additions: 50,
      deletions: 10,
      repository: { nameWithOwner: 'acme/web-app' },
      author: { __typename: 'User', login: 'alice', avatarUrl: null },
      reviewDecision: 'CHANGES_REQUESTED',
      commits: {
        nodes: [{ commit: { oid: 'new-sha', committedDate: '2026-01-02T09:00:00Z', statusCheckRollup: { state: 'SUCCESS', contexts: { nodes: [] } } } }],
      },
      latestReviews: {
        nodes: [
          { author: { login: 'bob' }, state: 'CHANGES_REQUESTED', submittedAt: '2026-01-01T12:00:00Z', commit: { oid: 'old-sha' } },
          { author: { login: 'carol' }, state: 'APPROVED', submittedAt: '2026-01-01T13:00:00Z', commit: { oid: 'new-sha' } },
          { author: { login: 'dan' }, state: 'APPROVED', submittedAt: '2026-01-01T14:00:00Z', commit: { oid: 'new-sha' } },
          { author: { login: 'carol' }, state: 'APPROVED', submittedAt: '2026-01-01T15:00:00Z', commit: { oid: 'new-sha' } },
        ],
      },
      timelineItems: {
        nodes: [{ createdAt: '2026-01-01T11:00:00Z', requestedReviewer: { login: 'bob' } }],
      },
    };

    const p = normalize(node, 'bob');
    assert.equal(p.repo, 'acme/web-app');
    assert.equal(p.branch, 'feat/caching');
    assert.equal(p.ticket, 'APP-142');
    assert.equal(p.author, 'alice');
    assert.equal(p.isBot, false);
    assert.equal(p.requestedAt, '2026-01-01T11:00:00Z');
    assert.deepEqual(p.approvedBy, ['carol', 'dan']);
    assert.equal(needsReReview(p), true);

    p.myReview.oid = 'new-sha';
    assert.equal(needsReReview(p), false);
  });
});

describe('gh typed errors', () => {
  it('classifies gh-missing, gh-auth, gh-rate-limit, and gh-failed errors', () => {
    const missing = classifyGhError(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }));
    assert.equal(missing.code, 'gh-missing');

    const auth = classifyGhError(new Error('exit 1'), 'To get started with GitHub CLI, please run: gh auth login');
    assert.equal(auth.code, 'gh-auth');

    const rate = classifyGhError(new Error('exit 1'), 'gh: API rate limit already exceeded for user ID 123 (HTTP 403)');
    assert.equal(rate.code, 'gh-rate-limit');

    const failed = classifyGhError(new Error('exit 1'), 'HTTP 502: Bad Gateway');
    assert.equal(failed.code, 'gh-failed');
  });

  it('rejects runGh with typed GhError when exec fails', async () => {
    const fakeExec = (_cmd, _args, _opts, cb) => {
      cb(Object.assign(new Error('not found'), { code: 'ENOENT' }), '', '');
      return { stdin: { end() {} } };
    };
    await assert.rejects(
      () => runGh({ query: '{ viewer { login } }' }, { exec: fakeExec }),
      (err) => err.code === 'gh-missing',
    );
  });

  it('retries runGh once on transient HTTP 502 errors', async () => {
    let calls = 0;
    const flakyExec = (_cmd, _args, _opts, cb) => {
      calls += 1;
      if (calls === 1) {
        cb(new Error('exit 1'), '', 'gh: HTTP 502');
      } else {
        cb(null, JSON.stringify({ data: { viewer: { login: 'alex' } } }), '');
      }
      return { stdin: { end() {} } };
    };
    const res = await runGh({ query: '{ viewer { login } }' }, { exec: flakyExec, retryDelayMs: 5 });
    assert.equal(calls, 2);
    assert.equal(res.data.viewer.login, 'alex');
  });
});

describe('fetchDashboardData following query', () => {
  const emptySearch = (withViewer) => ({
    data: {
      ...(withViewer ? { viewer: { login: 'alex', avatarUrl: null }, rateLimit: { cost: 1, remaining: 4999 } } : {}),
      search: { nodes: [] },
    },
  });

  it('skips the following query when no users are followed', async () => {
    const calls = [];
    const runner = async (payload) => {
      calls.push(payload);
      return emptySearch(calls.length === 1);
    };
    const res = await fetchDashboardData('org:acme', { runner, following: [] });
    assert.equal(calls.length, 3);
    assert.deepEqual(res.followingPrs, []);
  });

  it('runs the 4th following query with author qualifiers and keeps duplicates', async () => {
    const calls = [];
    const prNode = {
      id: 'PR_99',
      url: 'https://example.com/acme/web-app/pull/99',
      number: 99,
      title: 'Shared PR',
      isDraft: false,
      createdAt: '2026-01-01T10:00:00Z',
      updatedAt: '2026-01-02T10:00:00Z',
      additions: 12,
      deletions: 3,
      repository: { nameWithOwner: 'acme/web-app' },
      author: { __typename: 'User', login: 'alice', avatarUrl: null },
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      commits: { nodes: [] },
      reviewThreads: { nodes: [{ isResolved: false }] },
      reviewRequests: { nodes: [{ requestedReviewer: { login: 'alex' } }] },
    };
    const runner = async (payload) => {
      calls.push(payload);
      const q = payload.variables.q;
      if (q.includes('author:@me')) return emptySearch(true);
      if (q.includes('review-requested:@me') || q.includes('author:alice')) {
        return { data: { search: { nodes: [prNode] } } };
      }
      return emptySearch(false);
    };
    const res = await fetchDashboardData('org:acme', { runner, following: ['alice', 'bob'] });
    assert.equal(calls.length, 4);
    assert.ok(calls[3].variables.q.includes('author:alice author:bob org:acme'));
    assert.equal(res.review.length, 1);
    assert.equal(res.followingPrs.length, 1);
    assert.equal(res.followingPrs[0].url, prNode.url);
    assert.equal(res.followingPrs[0].category, 'ready');
    assert.equal(res.followingPrs[0].unresolved, 1);
    assert.deepEqual(res.followingPrs[0].reviewers, ['alex']);
  });
});
