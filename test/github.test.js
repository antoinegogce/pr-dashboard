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
  fetchFollowingPrs,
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

  it('keeps a failing job visible when another workflow has a passing job with the same name', () => {
    const run = (workflow, conclusion, id, event = 'pull_request') => ({
      __typename: 'CheckRun',
      name: 'build',
      conclusion,
      detailsUrl: `https://example.com/run/${id}`,
      checkSuite: { workflowRun: { event, workflow: { name: workflow } } },
    });
    const rollup = (...nodes) => ({ state: 'FAILURE', contexts: { nodes } });

    assert.deepEqual(failedChecks(rollup(run('Backend', 'FAILURE', 1), run('Frontend', 'SUCCESS', 2))), [
      { name: 'Backend / build', url: 'https://example.com/run/1' },
    ]);
    assert.deepEqual(failedChecks(rollup(run('Backend', 'FAILURE', 1, 'push'), run('Backend', 'SUCCESS', 2))), [
      { name: 'Backend / build', url: 'https://example.com/run/1' },
    ]);
    // Same workflow and event: this is a rerun, so the success wins
    assert.deepEqual(failedChecks(rollup(run('Backend', 'FAILURE', 1), run('Backend', 'SUCCESS', 2))), []);
    // No ambiguity: the short name is enough
    assert.deepEqual(failedChecks(rollup(run('Backend', 'FAILURE', 1))), [{ name: 'build', url: 'https://example.com/run/1' }]);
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

    const network = classifyGhError(new Error('exit 1'), 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com');
    assert.equal(network.code, 'gh-network');

    // execFile timeout: gh is killed and stderr is empty
    const timeout = classifyGhError(Object.assign(new Error('Command failed: gh api graphql --input -'), { killed: true, signal: 'SIGTERM' }));
    assert.equal(timeout.code, 'gh-timeout');
    assert.match(timeout.message, /did not answer within 60s/);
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

  it('retries runGh once when the network is unreachable', async () => {
    let calls = 0;
    const offlineExec = (_cmd, _args, _opts, cb) => {
      calls += 1;
      cb(new Error('exit 1'), '', 'error connecting to api.github.com');
      return { stdin: { end() {} } };
    };
    await assert.rejects(
      () => runGh({ query: '{ viewer { login } }' }, { exec: offlineExec, retryDelayMs: 5 }),
      (err) => err.code === 'gh-network',
    );
    assert.equal(calls, 2);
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

  it('lists followed PR IDs with author qualifiers, then loads their details and keeps duplicates', async () => {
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
      if (payload.variables.ids) return { data: { nodes: [prNode] } };
      const q = payload.variables.q;
      if (q.includes('author:@me')) return emptySearch(true);
      if (q.includes('author:alice')) return { data: { search: { issueCount: 1, nodes: [{ id: prNode.id }] } } };
      if (q.includes('review-requested:@me')) {
        return { data: { search: { nodes: [prNode] } } };
      }
      return emptySearch(false);
    };
    const res = await fetchDashboardData('org:acme', { runner, following: ['alice', 'bob'] });
    assert.equal(calls.length, 5);
    assert.deepEqual(calls[4].variables.ids, ['PR_99']);
    assert.equal(res.followingTotal, 1);
    assert.ok(calls[3].variables.q.includes('author:alice author:bob org:acme'));
    assert.equal(res.review.length, 1);
    assert.equal(res.followingPrs.length, 1);
    assert.equal(res.followingPrs[0].url, prNode.url);
    assert.equal(res.followingPrs[0].category, 'ready');
    assert.equal(res.followingPrs[0].unresolved, 1);
    assert.deepEqual(res.followingPrs[0].reviewers, ['alex']);
  });

  // 74 followed PRs on GitHub: more than one page of details
  const followingRunner = ({ count, issueCount = count, failBatch = () => false }) => {
    const batches = [];
    const runner = async ({ variables: { ids } }) => {
      if (!ids) return { data: { search: { issueCount, nodes: Array.from({ length: count }, (_, i) => ({ id: `PR_${i}` })) } } };
      batches.push(ids);
      if (failBatch(batches.length)) throw new Error('HTTP 502');
      return {
        data: {
          nodes: ids.map((id) => ({
            id, url: `https://example.com/acme/web-app/pull/${id}`, number: 1, title: id, repository: { nameWithOwner: 'acme/web-app' }, author: { login: 'alice' },
          })),
        },
      };
    };
    return { runner, batches };
  };

  it('loads every followed PR in small batches', async () => {
    const { runner, batches } = followingRunner({ count: 74 });
    const res = await fetchFollowingPrs('', ['alice'], { runner });
    assert.equal(res.prs.length, 74);
    assert.equal(new Set(res.prs.map((p) => p.id)).size, 74);
    assert.equal(res.total, 74);
    assert.equal(res.error, null);
    assert.ok(batches.length > 1 && batches.every((b) => b.length <= 10));
  });

  it('reports how many followed PRs exist when some could not be loaded', async () => {
    const capped = await fetchFollowingPrs('', ['alice'], followingRunner({ count: 100, issueCount: 130 }));
    assert.equal(capped.prs.length, 100);
    assert.equal(capped.total, 130);

    const partial = await fetchFollowingPrs('', ['alice'], followingRunner({ count: 25, failBatch: (n) => n === 2 }));
    assert.equal(partial.prs.length, 15);
    assert.equal(partial.total, 25);
    assert.equal(partial.error, 'HTTP 502');

    await assert.rejects(() => fetchFollowingPrs('', ['alice'], followingRunner({ count: 25, failBatch: () => true })), /HTTP 502/);
  });
});
