'use strict';
// Static generic demo dataset covering every dashboard section and badge without calling `gh`.

const { analyze } = require('./github');
const { DIGEST_PERIODS, computeDateRange } = require('./digest');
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
      approvedBy: ['bob', 'carol'],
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

function buildDemoSummary(lang = 'en', now = Date.now()) {
  const generatedAt = new Date(now).toISOString();
  if (lang === 'fr') {
    return {
      provider: 'claude',
      headline: 'Pagination par curseur sur la facturation et améliorations UI',
      paragraph: 'L’activité principale de la veille a porté sur le ticket APP-142, avec le passage coordonné à la pagination par curseur sur l’API facturation puis dans le front-end web-app. En parallèle, le design system s’enrichit d’une densité compacte pour les tableaux de données, un bug de focus clavier sur la modale des paramètres a été corrigé et les bornes d’autoscaling staging ont été ajustées côté infra.',
      highlights: [
        {
          topic: 'Facturation & pagination (APP-142)',
          detail: 'Migration coordonnée de l’endpoint factures et du tableau front vers une pagination par curseur.',
          refs: ['api-server#210', 'web-app#431'],
        },
        {
          topic: 'Design system & accessibilité',
          detail: 'Nouvelle variante compacte sur les tableaux de données et correction du piège de focus sur les dialogues.',
          refs: ['design-system#81', 'web-app#429'],
        },
        {
          topic: 'Infrastructure',
          detail: 'Ajustement des bornes d’autoscaling du pool de workers en staging.',
          refs: ['infra-terraform#94'],
        },
      ],
      generatedAt,
      cached: true,
    };
  }
  return {
    provider: 'claude',
    headline: 'Cursor pagination lands across invoices alongside UI and infra polish',
    paragraph: 'Yesterday’s main delivery was APP-142, landing coordinated cursor pagination on the invoices API and adopting it in the web-app table. Alongside that cross-repo effort, the design system gained a compact data-table density variant, a keyboard focus trap on the settings dialog was fixed, and staging worker autoscaling bounds were tuned.',
    highlights: [
      {
        topic: 'Invoices pagination (APP-142)',
        detail: 'Coordinated backend and frontend rollout of cursor-based pagination for invoices.',
        refs: ['api-server#210', 'web-app#431'],
      },
      {
        topic: 'UI & accessibility',
        detail: 'Added compact table density in the design system and fixed focus trapping on dialog close.',
        refs: ['design-system#81', 'web-app#429'],
      },
      {
        topic: 'Infrastructure',
        detail: 'Adjusted autoscaling bounds for the staging worker pool.',
        refs: ['infra-terraform#94'],
      },
    ],
    generatedAt,
    cached: true,
  };
}

function buildDemoDigest(period = 'last-workday', now = Date.now(), lang = 'en') {
  const p = DIGEST_PERIODS.includes(period) ? period : 'last-workday';
  const range = computeDateRange(p, new Date(now));
  const at = (isoDate, hhmm) => `${isoDate}T${hhmm}:00.000Z`;
  const lastDay = range.to;
  const firstDay = range.from;

  const basePrs = [
    {
      id: 'PR_digest_1',
      url: 'https://example.com/acme/api-server/pull/210',
      number: 210,
      title: 'APP-142: add cursor pagination to invoices endpoint',
      branch: 'feat/APP-142-invoice-pagination',
      baseBranch: 'main',
      repo: 'acme/api-server',
      author: 'alice',
      authorAvatar: null,
      isBot: false,
      mergedBy: 'bob',
      mergedAt: at(lastDay, '16:40'),
      additions: 245,
      deletions: 48,
      changedFiles: 7,
      labels: ['api'],
      ticket: 'APP-142',
    },
    {
      id: 'PR_digest_2',
      url: 'https://example.com/acme/web-app/pull/431',
      number: 431,
      title: 'APP-142: switch invoices table to cursor pagination',
      branch: 'feat/APP-142-web-pagination',
      baseBranch: 'main',
      repo: 'acme/web-app',
      author: 'alice',
      authorAvatar: null,
      isBot: false,
      mergedBy: 'alice',
      mergedAt: at(lastDay, '17:15'),
      additions: 162,
      deletions: 91,
      changedFiles: 5,
      labels: ['frontend'],
      ticket: 'APP-142',
    },
    {
      id: 'PR_digest_3',
      url: 'https://example.com/acme/design-system/pull/81',
      number: 81,
      title: 'APP-138: add compact density variant to data tables',
      branch: 'feat/APP-138-compact-table',
      baseBranch: 'main',
      repo: 'acme/design-system',
      author: 'carol',
      authorAvatar: null,
      isBot: false,
      mergedBy: 'carol',
      mergedAt: at(lastDay, '14:20'),
      additions: 118,
      deletions: 22,
      changedFiles: 4,
      labels: ['ui'],
      ticket: 'APP-138',
    },
    {
      id: 'PR_digest_4',
      url: 'https://example.com/acme/web-app/pull/429',
      number: 429,
      title: 'Fix keyboard focus trap when closing settings dialog',
      branch: 'fix/dialog-focus-trap',
      baseBranch: 'main',
      repo: 'acme/web-app',
      author: 'bob',
      authorAvatar: null,
      isBot: false,
      mergedBy: 'alex',
      mergedAt: at(lastDay, '11:05'),
      additions: 34,
      deletions: 12,
      changedFiles: 2,
      labels: ['bug'],
      ticket: null,
    },
    {
      id: 'PR_digest_5',
      url: 'https://example.com/acme/infra-terraform/pull/94',
      number: 94,
      title: 'Scale staging worker pool autoscaling bounds',
      branch: 'ops/staging-workers',
      baseBranch: 'main',
      repo: 'acme/infra-terraform',
      author: 'dan',
      authorAvatar: null,
      isBot: false,
      mergedBy: 'dan',
      mergedAt: at(lastDay, '09:50'),
      additions: 28,
      deletions: 10,
      changedFiles: 2,
      labels: ['infra'],
      ticket: null,
    },
    {
      id: 'PR_digest_6',
      url: 'https://example.com/acme/web-app/pull/428',
      number: 428,
      title: 'chore(deps): bump eslint from 9.21.0 to 9.22.0',
      branch: 'dependabot/npm_and_yarn/eslint-9.22.0',
      baseBranch: 'main',
      repo: 'acme/web-app',
      author: 'dependabot',
      authorAvatar: null,
      isBot: true,
      mergedBy: 'dependabot',
      mergedAt: at(lastDay, '08:10'),
      additions: 14,
      deletions: 14,
      changedFiles: 2,
      labels: ['dependencies'],
      ticket: null,
    },
    {
      id: 'PR_digest_7',
      url: 'https://example.com/acme/api-server/pull/208',
      number: 208,
      title: 'chore(deps): update docker node:22-alpine digest',
      branch: 'renovate/node-22',
      baseBranch: 'main',
      repo: 'acme/api-server',
      author: 'renovate',
      authorAvatar: null,
      isBot: true,
      mergedBy: 'renovate',
      mergedAt: at(lastDay, '07:45'),
      additions: 2,
      deletions: 2,
      changedFiles: 1,
      labels: ['dependencies'],
      ticket: null,
    },
  ];

  let prs = basePrs;
  if (p === 'today') {
    prs = basePrs.slice(0, 2);
  } else if (p === '7d') {
    prs = [
      ...basePrs,
      {
        id: 'PR_digest_8',
        url: 'https://example.com/acme/api-server/pull/202',
        number: 202,
        title: 'APP-131: emit structured audit events for token rotation',
        branch: 'feat/APP-131-audit-rotation',
        baseBranch: 'main',
        repo: 'acme/api-server',
        author: 'bob',
        authorAvatar: null,
        isBot: false,
        mergedBy: 'alice',
        mergedAt: at(firstDay, '15:30'),
        additions: 189,
        deletions: 31,
        changedFiles: 6,
        labels: ['security'],
        ticket: 'APP-131',
      },
    ];
  }

  const demoSummary = buildDemoSummary(lang, now);
  const annotatedPrs = prs.map((p) => ({
    defaultBranch: p.defaultBranch || 'main',
    isDefaultBranch: p.isDefaultBranch ?? ((p.baseBranch || 'main') === (p.defaultBranch || 'main')),
    ...p,
  }));
  return {
    configured: true,
    filter: 'org:acme',
    period: range.period,
    from: range.from,
    to: range.to,
    totalCount: annotatedPrs.length,
    truncated: false,
    prs: annotatedPrs,
    localRepos: ['acme/web-app', 'acme/api-server', 'acme/design-system'],
    aiProvider: 'claude',
    cachedSummaries: {
      'all:default': demoSummary,
      'local:default': demoSummary,
      'all:any': demoSummary,
      'local:any': demoSummary,
    },
    fetchedAt: new Date(now).toISOString(),
    error: null,
  };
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
      title: 'APP-142: Add keyboard shortcuts for command palette',
      ticket: 'APP-142',
      repo: 'acme/web-app',
      createdAt: ago(2 * DAY),
      updatedAt: ago(5 * MIN),
      additions: 184,
      deletions: 29,
      reviewDecision: 'APPROVED',
      approvedBy: ['alice', 'bob'],
      mergeable: 'MERGEABLE',
      mergeState: 'CLEAN',
      ci: 'SUCCESS',
    }),
    // Needs attention: failing CI with multiple jobs + log links
    makeMyPr({
      id: 'PR_demo_189',
      url: 'https://example.com/acme/api-server/pull/189',
      number: 189,
      title: 'APP-142: Migrate session store to Redis cluster',
      ticket: 'APP-142',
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
      approvedBy: ['alice'],
      mergeable: 'MERGEABLE',
      mergeState: 'BLOCKED',
      ci: 'SUCCESS',
      reviewers: ['bob'],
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

  const demoDigest = buildDemoDigest('last-workday', now);
  const humanCount = demoDigest.prs.filter((p) => !p.isBot).length;

  return {
    viewer: { login: 'alex', avatarUrl: null },
    mine,
    review,
    reReview,
    following,
    followingPrs,
    events,
    capabilities: { ide: null, ideLabel: null, claude: false, actionAi: 'off', ghActions: false, localRepos: [] },
    digestSummary: {
      configured: true,
      filter: demoDigest.filter,
      period: 'last-workday',
      from: demoDigest.from,
      to: demoDigest.to,
      humanCount,
      botCount: demoDigest.prs.length - humanCount,
      fetchedAt: demoDigest.fetchedAt,
      error: null,
    },
    update: { ...EMPTY_UPDATE },
    updatedAt: new Date(now).toISOString(),
    error: null,
    rateLimit: { cost: 0, remaining: 5000 },
    pollSeconds: config.pollSeconds,
    staleDays: config.staleDays,
    ticketUrlTemplate: '',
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
      digestFilter: 'org:acme',
      digestAi: 'claude',
      ticketUrlTemplate: '',
      lang: config.lang || 'en',
      ide: '',
      claude: false,
      actionAi: 'off',
      ghActions: false,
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
    getDigest: async ({ period = 'last-workday' } = {}) => {
      if (!DIGEST_PERIODS.includes(period)) {
        const err = new Error(`Invalid digest period "${period}"`);
        err.statusCode = 400;
        throw err;
      }
      return buildDemoDigest(period, Date.now(), config.lang || 'en');
    },
    refreshDigest: async ({ period = 'last-workday' } = {}) => {
      if (!DIGEST_PERIODS.includes(period)) {
        const err = new Error(`Invalid digest period "${period}"`);
        err.statusCode = 400;
        throw err;
      }
      return buildDemoDigest(period, Date.now(), config.lang || 'en');
    },
    summarizeDigest: async ({ period = 'last-workday' } = {}) => {
      if (!DIGEST_PERIODS.includes(period)) {
        const err = new Error(`Invalid digest period "${period}"`);
        err.statusCode = 400;
        throw err;
      }
      return { summary: buildDemoSummary(config.lang || 'en', Date.now()), error: null, errorCode: null };
    },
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

module.exports = { buildDemoDigest, buildDemoState, createDemoDashboard };
