'use strict';
// Static generic demo dataset covering every dashboard section and badge without calling `gh`.

const { analyze } = require('./github');
const { strings } = require('./i18n');
const { normalizeLogin, MAX_FOLLOWING } = require('./config');
const { IDE_SPECS } = require('./actions');
const { EMPTY_UPDATE } = require('./updater');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function buildDemoFollowingPool(ago, review, reReview) {
  const classify = (p) => ({ ...p, ...analyze(p) });
  return [
    // Duplicate of a PR already in "Waiting for your review" to demonstrate full colleague visibility
    ...review.filter((p) => !p.isBot).map((p) => classify({
      ...p,
      mergeable: 'MERGEABLE',
      mergeState: 'BLOCKED',
      reviewers: ['alex'],
    })),
    // Duplicate of a PR already in "Needs re-review"
    ...reReview.map((p) => classify({
      ...p,
      mergeable: 'MERGEABLE',
      mergeState: p.reviewDecision === 'CHANGES_REQUESTED' ? 'BLOCKED' : 'UNSTABLE',
      reviewers: ['alex'],
    })),
    // Additional PRs from followed colleagues
    classify({
      id: 'PR_demo_425',
      url: 'https://example.com/acme/web-app/pull/425',
      number: 425,
      title: 'Add CSV export for billing summary table',
      repo: 'acme/web-app',
      author: 'alice',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(1 * DAY),
      updatedAt: ago(35 * MIN),
      additions: 162,
      deletions: 14,
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      mergeState: 'CLEAN',
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'a425000',
      headAt: ago(40 * MIN),
      unresolved: 0,
      reviewers: [],
    }),
    classify({
      id: 'PR_demo_201',
      url: 'https://example.com/acme/api-server/pull/201',
      number: 201,
      title: 'Retry transient S3 uploads with exponential backoff',
      repo: 'acme/api-server',
      author: 'bob',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(2 * DAY),
      updatedAt: ago(50 * MIN),
      additions: 118,
      deletions: 23,
      reviewDecision: 'REVIEW_REQUIRED',
      mergeable: 'MERGEABLE',
      mergeState: 'UNSTABLE',
      ci: 'FAILURE',
      failedChecks: [
        { name: 'storage-tests', url: 'https://example.com/acme/api-server/actions/runs/1050/job/1' },
      ],
      headOid: 'b201000',
      headAt: ago(55 * MIN),
      unresolved: 1,
      reviewers: ['carol'],
    }),
    classify({
      id: 'PR_demo_78',
      url: 'https://example.com/acme/design-system/pull/78',
      number: 78,
      title: 'WIP: high-contrast theme tokens for charts',
      repo: 'acme/design-system',
      author: 'carol',
      authorAvatar: null,
      isBot: false,
      isDraft: true,
      createdAt: ago(10 * HOUR),
      updatedAt: ago(3 * HOUR),
      additions: 88,
      deletions: 12,
      reviewDecision: null,
      mergeable: 'MERGEABLE',
      mergeState: 'DRAFT',
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'c078000',
      headAt: ago(3 * HOUR),
      unresolved: 0,
      reviewers: [],
    }),
  ];
}

function buildDemoState(config, now = Date.now(), followingOverride) {
  const lang = config.lang || 'en';
  const t = strings(lang);
  const ago = (ms) => new Date(now - ms).toISOString();

  const makeMyPr = (base) => ({
    author: 'alex',
    authorAvatar: null,
    isBot: false,
    isDraft: false,
    failedChecks: [],
    unresolved: 0,
    reviewers: [],
    headOid: 'a1b2c3d',
    headAt: base.updatedAt,
    ...base,
    ...analyze(base),
  });

  const mine = [
    // Ready to merge
    makeMyPr({
      id: 'PR_demo_412',
      url: 'https://example.com/acme/web-app/pull/412',
      number: 412,
      title: 'Add keyboard shortcuts for command palette',
      repo: 'acme/web-app',
      createdAt: ago(2 * DAY),
      updatedAt: ago(5 * MIN),
      additions: 184,
      deletions: 29,
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      mergeState: 'CLEAN',
      ci: 'SUCCESS',
    }),
    // Needs attention: failing CI with multiple jobs + log links
    makeMyPr({
      id: 'PR_demo_189',
      url: 'https://example.com/acme/api-server/pull/189',
      number: 189,
      title: 'Migrate session store to Redis cluster',
      repo: 'acme/api-server',
      createdAt: ago(3 * DAY),
      updatedAt: ago(12 * MIN),
      additions: 312,
      deletions: 94,
      reviewDecision: 'REVIEW_REQUIRED',
      mergeable: 'MERGEABLE',
      mergeState: 'UNSTABLE',
      ci: 'FAILURE',
      failedChecks: [
        { name: 'unit-tests', url: 'https://example.com/acme/api-server/actions/runs/1042/job/1' },
        { name: 'integration-redis', url: 'https://example.com/acme/api-server/actions/runs/1042/job/2' },
        { name: 'lint', url: 'https://example.com/acme/api-server/actions/runs/1042/job/3' },
      ],
      unresolved: 1,
      reviewers: ['bob'],
    }),
    // Needs attention: changes requested + conflicts + behind
    makeMyPr({
      id: 'PR_demo_408',
      url: 'https://example.com/acme/web-app/pull/408',
      number: 408,
      title: 'Refactor OAuth callback error handling',
      repo: 'acme/web-app',
      createdAt: ago(4 * DAY),
      updatedAt: ago(3 * HOUR),
      additions: 96,
      deletions: 61,
      reviewDecision: 'CHANGES_REQUESTED',
      mergeable: 'CONFLICTING',
      mergeState: 'BEHIND',
      ci: 'SUCCESS',
      unresolved: 2,
    }),
    // Waiting: stale PR
    makeMyPr({
      id: 'PR_demo_74',
      url: 'https://example.com/acme/design-system/pull/74',
      number: 74,
      title: 'Unify focus ring tokens across form controls',
      repo: 'acme/design-system',
      createdAt: ago(6 * DAY),
      updatedAt: ago(5 * DAY),
      additions: 64,
      deletions: 48,
      reviewDecision: 'REVIEW_REQUIRED',
      mergeable: 'MERGEABLE',
      mergeState: 'BLOCKED',
      ci: 'SUCCESS',
      reviewers: ['alice', 'bob'],
    }),
    // Waiting: CI running
    makeMyPr({
      id: 'PR_demo_195',
      url: 'https://example.com/acme/api-server/pull/195',
      number: 195,
      title: 'Expose OpenTelemetry metrics endpoint',
      repo: 'acme/api-server',
      createdAt: ago(1 * DAY),
      updatedAt: ago(2 * HOUR),
      additions: 228,
      deletions: 14,
      reviewDecision: 'REVIEW_REQUIRED',
      mergeable: 'MERGEABLE',
      mergeState: 'BLOCKED',
      ci: 'PENDING',
      reviewers: ['carol'],
    }),
    // Draft
    makeMyPr({
      id: 'PR_demo_419',
      url: 'https://example.com/acme/web-app/pull/419',
      number: 419,
      title: 'WIP: virtualized log viewer for deployments',
      repo: 'acme/web-app',
      isDraft: true,
      createdAt: ago(18 * HOUR),
      updatedAt: ago(4 * HOUR),
      additions: 410,
      deletions: 32,
      reviewDecision: null,
      mergeable: 'MERGEABLE',
      mergeState: 'DRAFT',
      ci: 'SUCCESS',
    }),
  ];

  const review = [
    // Overdue review request
    {
      id: 'PR_demo_399',
      url: 'https://example.com/acme/web-app/pull/399',
      number: 399,
      title: 'Switch chart tooltips to floating popover',
      repo: 'acme/web-app',
      author: 'alice',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(6 * DAY),
      updatedAt: ago(2 * DAY),
      requestedAt: ago(5 * DAY),
      additions: 142,
      deletions: 58,
      reviewDecision: 'REVIEW_REQUIRED',
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'f112233',
      headAt: ago(2 * DAY),
      unresolved: 0,
      reviewers: [],
      myReview: null,
    },
    // Recent review request
    {
      id: 'PR_demo_198',
      url: 'https://example.com/acme/api-server/pull/198',
      number: 198,
      title: 'Add rate limiting for webhook deliveries',
      repo: 'acme/api-server',
      author: 'bob',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(3 * HOUR),
      updatedAt: ago(1 * HOUR),
      requestedAt: ago(2 * HOUR),
      additions: 215,
      deletions: 19,
      reviewDecision: 'REVIEW_REQUIRED',
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'e445566',
      headAt: ago(1 * HOUR),
      unresolved: 0,
      reviewers: [],
      myReview: null,
    },
    // Bot PR (folded into Bots section)
    {
      id: 'PR_demo_420',
      url: 'https://example.com/acme/web-app/pull/420',
      number: 420,
      title: 'chore(deps): bump typescript from 5.7.2 to 5.8.0',
      repo: 'acme/web-app',
      author: 'dependabot',
      authorAvatar: null,
      isBot: true,
      isDraft: false,
      createdAt: ago(1 * DAY),
      updatedAt: ago(12 * HOUR),
      requestedAt: ago(1 * DAY),
      additions: 18,
      deletions: 18,
      reviewDecision: null,
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'd778899',
      headAt: ago(12 * HOUR),
      unresolved: 0,
      reviewers: [],
      myReview: null,
    },
  ];

  const reReview = [
    {
      id: 'PR_demo_405',
      url: 'https://example.com/acme/web-app/pull/405',
      number: 405,
      title: 'Support dark mode in exported SVG graphs',
      repo: 'acme/web-app',
      author: 'carol',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(3 * DAY),
      updatedAt: ago(18 * MIN),
      requestedAt: ago(3 * DAY),
      additions: 134,
      deletions: 41,
      reviewDecision: 'CHANGES_REQUESTED',
      ci: 'SUCCESS',
      failedChecks: [],
      headOid: 'c990011',
      headAt: ago(18 * MIN),
      unresolved: 0,
      reviewers: [],
      myReview: { state: 'CHANGES_REQUESTED', at: ago(1 * DAY), oid: 'c110000' },
    },
    {
      id: 'PR_demo_72',
      url: 'https://example.com/acme/design-system/pull/72',
      number: 72,
      title: 'Refine badge spacing in compact tables',
      repo: 'acme/design-system',
      author: 'bob',
      authorAvatar: null,
      isBot: false,
      isDraft: false,
      createdAt: ago(2 * DAY),
      updatedAt: ago(3 * HOUR),
      requestedAt: ago(2 * DAY),
      additions: 27,
      deletions: 12,
      reviewDecision: 'APPROVED',
      ci: 'PENDING',
      failedChecks: [],
      headOid: 'b223344',
      headAt: ago(3 * HOUR),
      unresolved: 0,
      reviewers: [],
      myReview: { state: 'APPROVED', at: ago(1 * DAY), oid: 'b112233' },
    },
  ];

  const following = followingOverride !== undefined
    ? [...followingOverride]
    : ['alice', 'bob'];
  const followingSet = new Set(following);
  const followingPrs = buildDemoFollowingPool(ago, review, reReview)
    .filter((p) => followingSet.has(p.author.toLowerCase()));

  const events = [
    {
      at: ago(5 * MIN),
      kind: 'ready',
      url: 'https://example.com/acme/web-app/pull/412',
      repo: 'acme/web-app',
      number: 412,
      title: 'Add keyboard shortcuts for command palette',
      message: t.ready,
    },
    {
      at: ago(12 * MIN),
      kind: 'fix',
      url: 'https://example.com/acme/api-server/pull/189',
      repo: 'acme/api-server',
      number: 189,
      title: 'Migrate session store to Redis cluster',
      message: t.fix(t.ciWith('unit-tests, integration-redis +1')),
      link: 'https://example.com/acme/api-server/actions/runs/1042/job/1',
    },
    {
      at: ago(18 * MIN),
      kind: 'rereview',
      url: 'https://example.com/acme/web-app/pull/405',
      repo: 'acme/web-app',
      number: 405,
      title: 'Support dark mode in exported SVG graphs',
      message: t.rereview('carol'),
    },
    {
      at: ago(2 * HOUR),
      kind: 'review',
      url: 'https://example.com/acme/api-server/pull/198',
      repo: 'acme/api-server',
      number: 198,
      title: 'Add rate limiting for webhook deliveries',
      message: t.review('bob'),
    },
    {
      at: ago(3 * HOUR),
      kind: 'comment',
      url: 'https://example.com/acme/web-app/pull/408',
      repo: 'acme/web-app',
      number: 408,
      title: 'Refactor OAuth callback error handling',
      message: t.threads(2),
    },
    {
      at: ago(4 * HOUR),
      kind: 'approved',
      url: 'https://example.com/acme/web-app/pull/412',
      repo: 'acme/web-app',
      number: 412,
      title: 'Add keyboard shortcuts for command palette',
      message: t.approved,
    },
    {
      at: ago(6 * HOUR),
      kind: 'merged',
      url: 'https://example.com/acme/design-system/pull/71',
      repo: 'acme/design-system',
      number: 71,
      title: 'Add tabular numerals utility for timestamps',
      message: t.merged('alice'),
    },
    {
      at: ago(8 * HOUR),
      kind: 'closed',
      url: 'https://example.com/acme/api-server/pull/176',
      repo: 'acme/api-server',
      number: 176,
      title: 'Experiment: custom polling transport',
      message: t.closed(null),
    },
  ];

  return {
    viewer: { login: 'alex', avatarUrl: null },
    mine,
    review,
    reReview,
    following,
    followingPrs,
    events,
    capabilities: { ide: null, ideLabel: null, claude: false, localRepos: [] },
    update: { ...EMPTY_UPDATE },
    updatedAt: new Date(now).toISOString(),
    error: null,
    rateLimit: { cost: 0, remaining: 5000 },
    pollSeconds: config.pollSeconds,
    staleDays: config.staleDays,
    lang,
  };
}

function createDemoDashboard(config) {
  let following = ['alice', 'bob'];
  let state = buildDemoState(config, Date.now(), following);

  return {
    getState: () => state,
    getSettings: () => ({
      demo: true,
      pollSeconds: config.pollSeconds,
      staleDays: config.staleDays,
      notify: Boolean(config.notify),
      filter: config.filter || '',
      lang: config.lang || 'en',
      ide: '',
      claude: false,
      reposDirs: [],
      detectedReposCount: 0,
      ideOptions: Object.entries(IDE_SPECS).map(([id, spec]) => ({ id, label: spec.label })),
    }),
    updateSettings: async () => {
      const err = new Error('Settings cannot be saved in demo mode');
      err.statusCode = 400;
      throw err;
    },
    poll: async () => { state = buildDemoState(config, Date.now(), following); },
    updateFollowing: async ({ action, login: rawLogin }) => {
      const login = normalizeLogin(rawLogin);
      if (!login) {
        const err = new Error('Invalid GitHub username');
        err.statusCode = 400;
        throw err;
      }
      if (action === 'add') {
        if (!following.includes(login)) {
          if (following.length >= MAX_FOLLOWING) {
            const err = new Error(`Maximum of ${MAX_FOLLOWING} followed users reached`);
            err.statusCode = 400;
            throw err;
          }
          following = [...following, login];
        }
      } else if (action === 'remove') {
        following = following.filter((u) => u !== login);
      } else {
        const err = new Error('Invalid action (expected "add" or "remove")');
        err.statusCode = 400;
        throw err;
      }
      state = buildDemoState(config, Date.now(), following);
      return state;
    },
    runAction: async () => {
      const err = new Error('Local IDE/Claude actions are disabled in demo mode');
      err.statusCode = 400;
      throw err;
    },
    runUpdate: async () => {
      const err = new Error('Updates are disabled in demo mode');
      err.statusCode = 400;
      throw err;
    },
    start: () => {},
    stop: () => {},
  };
}

module.exports = { buildDemoState, createDemoDashboard };
