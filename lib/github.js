'use strict';
// GitHub GraphQL client built on top of the `gh` CLI.
// Never touches tokens directly — authentication is delegated to `gh`.

const { execFile } = require('node:child_process');
const { computeDateRange, isBotAuthor, extractTicket } = require('./digest');

// Three separate queries (executed in parallel): a single combined query hits GitHub's
// 10s timeout when a user has many PRs. Mergeability is expensive to compute, so it is
// only requested for the viewer's own PRs.
const PR_FIELDS = `
  id number title url headRefName isDraft createdAt updatedAt additions deletions
  repository { nameWithOwner }
  author { __typename login avatarUrl }
  reviewDecision
  commits(last: 1) { nodes { commit { oid committedDate statusCheckRollup { state contexts(first: 100) { nodes {
    __typename
    ... on CheckRun { name conclusion detailsUrl checkSuite { workflowRun { event workflow { name } } } }
    ... on StatusContext { context state targetUrl }
  } } } } } }`;

const MINE_QUERY = `
query($q: String!) {
  viewer { login avatarUrl }
  rateLimit { cost remaining }
  search(query: $q, type: ISSUE, first: 50) { nodes { ... on PullRequest {
    ${PR_FIELDS}
    mergeable mergeStateStatus
    reviewThreads(first: 100) { nodes { isResolved } }
    reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
    latestReviews(first: 20) { nodes { author { login } state } }
  } } }
}`;

const OTHERS_QUERY = `
query($q: String!) {
  search(query: $q, type: ISSUE, first: 30) { nodes { ... on PullRequest {
    ${PR_FIELDS}
    latestReviews(first: 50) { nodes { author { login } state submittedAt commit { oid } } }
    timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: 20) { nodes {
      ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { login } } }
    } }
  } } }
}`;

// Look up PRs that disappeared from the open list (merged or closed, and by whom).
const GONE_QUERY = `
query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest {
    url number title state merged mergedBy { login }
    repository { nameWithOwner }
    timelineItems(itemTypes: [CLOSED_EVENT], last: 1) { nodes { ... on ClosedEvent { actor { login } } } }
  } }
}`;

// Open PRs authored by followed colleagues, in two steps: list the IDs (fast), then load the
// details in small parallel batches. A batch of 20 detailed PRs already takes up to 9s, close to
// GitHub GraphQL's 10s timeout, and sequential pages would slow every poll down.
const FOLLOWING_IDS_QUERY = `
query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest { id } } }
}`;
const FOLLOWING_BATCH_SIZE = 10;

// Omits `mergeable` and `mergeStateStatus`: computing mergeability across this many PRs
// frequently exceeds the same timeout (HTTP 502).
const FOLLOWING_QUERY = `
query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest {
    ${PR_FIELDS}
    reviewThreads(first: 100) { nodes { isResolved } }
    reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
    latestReviews(first: 20) { nodes { author { login } state } }
  } }
}`;

// Lightweight query for the Daily Digest (merged PRs over a date range).
// Uses page size 50 and resolves repository defaultBranchRef in a separate batched `nodes` query
// to stay well under GitHub GraphQL's 10s timeout (HTTP 502).
const DIGEST_QUERY = `
query($q: String!, $after: String) {
  rateLimit { cost remaining }
  search(query: $q, type: ISSUE, first: 50, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {
      id number title url headRefName baseRefName mergedAt additions deletions changedFiles bodyText
      repository { id nameWithOwner }
      author { __typename login avatarUrl }
      mergedBy { login }
      labels(first: 8) { nodes { name } }
    } }
  }
}`;

const REPO_DEFAULT_BRANCH_QUERY = `
query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Repository {
    id
    defaultBranchRef { name }
  } }
}`;

const AUTH_ERROR_RE = /gh auth login|not logged in|no oauth token|authentication|bad credentials|http 401|token.*expired/i;
const RATE_LIMIT_RE = /rate limit|secondary rate limit|abuse detection|http 429|api rate limit exceeded/i;
const NETWORK_ERROR_RE = /error connecting to|could not resolve host|no such host|dial tcp|i\/o timeout|tls handshake timeout|network is unreachable|connection (?:refused|reset|timed out)|econnreset|etimedout|eai_again/i;
const TRANSIENT_ERROR_RE = /http 50[234]|bad gateway|service unavailable|gateway timeout|unexpected end of json input/i;
const GH_TIMEOUT_MS = 60_000;

class GhError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'GhError';
    this.code = code; // 'gh-missing' | 'gh-auth' | 'gh-rate-limit' | 'gh-network' | 'gh-timeout' | 'gh-failed'
    if (cause) this.cause = cause;
  }
}

function classifyGhError(err, stderr = '', stdout = '') {
  if (err && err.code === 'ENOENT') {
    return new GhError(
      'gh-missing',
      'GitHub CLI (gh) was not found in PATH. Install it from https://cli.github.com/',
      err,
    );
  }
  // execFile kills gh on timeout, with nothing on stderr to explain why.
  if (err?.killed) {
    return new GhError('gh-timeout', `GitHub did not answer within ${GH_TIMEOUT_MS / 1000}s (gh was stopped)`, err);
  }
  const detail = (stderr || stdout || err?.message || 'Unknown gh error').trim();
  if (AUTH_ERROR_RE.test(detail)) {
    return new GhError('gh-auth', `GitHub CLI is not authenticated. Run "gh auth login". (${detail})`, err);
  }
  if (RATE_LIMIT_RE.test(detail)) {
    return new GhError('gh-rate-limit', detail, err);
  }
  if (NETWORK_ERROR_RE.test(detail)) {
    return new GhError('gh-network', detail, err);
  }
  return new GhError('gh-failed', detail, err);
}

function runGhOnce(body, { exec = execFile } = {}) {
  return new Promise((resolve, reject) => {
    const child = exec(
      'gh', ['api', 'graphql', '--input', '-'],
      { maxBuffer: 50 * 1024 * 1024, windowsHide: true, timeout: GH_TIMEOUT_MS },
      (err, stdout, stderr) => {
        if (err) return reject(classifyGhError(err, stderr, stdout));
        let parsed;
        try {
          parsed = JSON.parse(stdout);
        } catch (parseErr) {
          return reject(new GhError('gh-failed', `Invalid JSON returned by gh: ${parseErr.message}`, parseErr));
        }
        if (!parsed?.data && parsed?.errors?.length) {
          const msg = parsed.errors.map((e) => e.message).filter(Boolean).join('; ') || 'GraphQL error';
          return reject(classifyGhError(new Error(msg), msg));
        }
        resolve(parsed);
      },
    );
    if (child?.stdin) child.stdin.end(JSON.stringify(body));
  });
}

async function runGh(body, { exec = execFile, retries = 1, retryDelayMs = 1500 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await runGhOnce(body, { exec });
    } catch (err) {
      const retryable = err?.code === 'gh-network'
        || (err?.code === 'gh-failed' && TRANSIENT_ERROR_RE.test(err.message || ''));
      if (!retryable || attempt >= retries) throw err;
      attempt += 1;
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
}

const FAILED_CONCLUSIONS = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED']);

function safeHttpUrl(u) {
  if (typeof u !== 'string') return null;
  try {
    const parsed = new URL(u.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

// Extract failing CI jobs with links to their logs.
// Re-run jobs that later succeeded are excluded, and duplicate failures are deduplicated.
// Jobs are identified by workflow, event, and name (like `gh pr checks`): a "build" job passing
// in one workflow must not hide a "build" job failing in another.
function failedChecks(rollup) {
  if (!rollup || (rollup.state !== 'FAILURE' && rollup.state !== 'ERROR')) return [];
  const jobs = new Map();
  const jobsPerName = new Map();
  for (const c of rollup.contexts?.nodes ?? []) {
    if (!c) continue;
    const name = c.name ?? c.context;
    if (!name) continue;
    const isRun = c.__typename === 'CheckRun';
    const failed = isRun ? FAILED_CONCLUSIONS.has(c.conclusion) : c.state === 'FAILURE' || c.state === 'ERROR';
    const ok = isRun ? c.conclusion === 'SUCCESS' : c.state === 'SUCCESS';
    const run = c.checkSuite?.workflowRun;
    const workflow = run?.workflow?.name ?? '';
    const key = JSON.stringify([workflow, run?.event ?? '', name]);
    let cur = jobs.get(key);
    if (!cur) {
      cur = { name, workflow, url: null, failed: false, ok: false };
      jobs.set(key, cur);
      jobsPerName.set(name, (jobsPerName.get(name) ?? 0) + 1);
    }
    if (failed) {
      cur.failed = true;
      cur.url ??= safeHttpUrl(isRun ? c.detailsUrl : c.targetUrl);
    }
    if (ok) cur.ok = true;
  }
  return [...jobs.values()]
    .filter((c) => c.failed && !c.ok)
    .map(({ name, workflow, url }) => ({
      name: workflow && jobsPerName.get(name) > 1 ? `${workflow} / ${name}` : name,
      url,
    }));
}

function normalize(n, me) {
  const head = n.commits?.nodes?.[0]?.commit;
  const p = {
    id: n.id,
    url: n.url,
    number: n.number,
    title: n.title,
    branch: n.headRefName ?? null,
    ticket: extractTicket(n.title, n.headRefName),
    repo: n.repository.nameWithOwner,
    author: n.author?.login ?? 'ghost',
    authorAvatar: n.author?.avatarUrl ?? null,
    isBot: n.author?.__typename === 'Bot',
    isDraft: Boolean(n.isDraft),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    additions: n.additions,
    deletions: n.deletions,
    reviewDecision: n.reviewDecision ?? null, // APPROVED | CHANGES_REQUESTED | REVIEW_REQUIRED | null
    mergeable: n.mergeable ?? null, // MERGEABLE | CONFLICTING | UNKNOWN
    mergeState: n.mergeStateStatus ?? null, // CLEAN | BLOCKED | BEHIND | DIRTY | UNSTABLE | HAS_HOOKS | DRAFT | UNKNOWN
    ci: head?.statusCheckRollup?.state ?? null, // SUCCESS | FAILURE | ERROR | PENDING | EXPECTED | null
    failedChecks: failedChecks(head?.statusCheckRollup),
    headOid: head?.oid ?? null,
    headAt: head?.committedDate ?? null,
    unresolved: (n.reviewThreads?.nodes ?? []).filter((t) => t && !t.isResolved).length,
    reviewers: (n.reviewRequests?.nodes ?? [])
      .map((r) => r?.requestedReviewer?.login ?? (r?.requestedReviewer?.slug && `@${r.requestedReviewer.slug}`))
      .filter(Boolean),
    approvedBy: [...new Set((n.latestReviews?.nodes ?? [])
      .filter((r) => r?.state === 'APPROVED' && r?.author?.login)
      .map((r) => r.author.login))],
  };
  if (n.latestReviews && n.timelineItems) {
    const r = (n.latestReviews.nodes ?? []).find((x) => x?.author?.login === me);
    p.myReview = r ? { state: r.state, at: r.submittedAt, oid: r.commit?.oid ?? null } : null;
    const req = (n.timelineItems.nodes ?? []).filter((e) => e?.requestedReviewer?.login === me).pop();
    p.requestedAt = req?.createdAt ?? n.createdAt;
  }
  return p;
}

// True when the viewer has already reviewed this PR and new commits were pushed since.
const needsReReview = (p) => Boolean(p.myReview && p.headOid && p.myReview.oid !== p.headOid);

// Classify a PR into one of the 4 status columns: ready | fix | waiting | draft.
// Works both for "My PRs" (with mergeStateStatus) and "Following" (without expensive mergeability).
// Reason codes are language-independent: ci | conflicts | changes | behind.
function analyze(p) {
  const reasons = [];
  if (p.ci === 'FAILURE' || p.ci === 'ERROR') reasons.push('ci');
  if (p.mergeable === 'CONFLICTING') reasons.push('conflicts');
  if (p.reviewDecision === 'CHANGES_REQUESTED') reasons.push('changes');
  if (p.mergeState === 'BEHIND') reasons.push('behind');

  let category;
  if (p.isDraft) category = 'draft';
  else if (reasons.length) category = 'fix';
  else if (p.mergeState === 'CLEAN' || p.mergeState === 'HAS_HOOKS') category = 'ready';
  else if (!p.mergeState && p.reviewDecision === 'APPROVED' && (p.ci === 'SUCCESS' || p.ci === null)) category = 'ready';
  else category = 'waiting';
  return { category, reasons };
}

// Returns { prs, total, error }: `total` counts every matching PR on GitHub, so callers can tell
// when some are missing (more than 100 PRs, or a batch that failed, reported in `error`).
async function fetchFollowingPrs(filter = '', following = [], { runner = runGh } = {}) {
  if (!following.length) return { prs: [], total: 0, error: null };
  const suffix = filter ? ` ${filter}` : '';
  const authors = following.map((u) => `author:${u}`).join(' ');
  const q = `is:pr is:open archived:false sort:updated-desc ${authors}${suffix}`;
  const found = (await runner({ query: FOLLOWING_IDS_QUERY, variables: { q } })).data?.search;
  const ids = [...new Set((found?.nodes ?? []).map((n) => n?.id).filter(Boolean))];

  const batches = [];
  for (let i = 0; i < ids.length; i += FOLLOWING_BATCH_SIZE) batches.push(ids.slice(i, i + FOLLOWING_BATCH_SIZE));
  const results = await Promise.allSettled(
    batches.map((batch) => runner({ query: FOLLOWING_QUERY, variables: { ids: batch } })),
  );
  const failure = results.find((r) => r.status === 'rejected')?.reason ?? null;
  if (failure && results.every((r) => r.status === 'rejected')) throw failure;

  const prs = results
    .flatMap((r) => r.value?.data?.nodes ?? [])
    .filter((n) => n?.url)
    .map((n) => {
      const p = normalize(n, '');
      return { ...p, ...analyze(p) };
    });
  return { prs, total: Math.max(found?.issueCount ?? 0, prs.length), error: failure?.message ?? null };
}

async function fetchDashboardData(filter = '', { runner = runGh, following = [] } = {}) {
  const suffix = filter ? ` ${filter}` : '';
  const q = (s) => `is:pr is:open archived:false sort:updated-desc ${s}${suffix}`;
  const [m, r, rr, followingRes] = await Promise.all([
    runner({ query: MINE_QUERY, variables: { q: q('author:@me') } }),
    runner({ query: OTHERS_QUERY, variables: { q: q('review-requested:@me') } }),
    runner({ query: OTHERS_QUERY, variables: { q: q('reviewed-by:@me -author:@me') } }),
    fetchFollowingPrs(filter, following, { runner })
      .catch((err) => ({ prs: null, total: null, error: err.message })),
  ]);
  const d = m.data;
  const me = d.viewer.login;
  const list = (res) => (res.data.search.nodes ?? []).filter((n) => n?.url).map((n) => normalize(n, me));
  const mine = list(m).map((p) => ({ ...p, ...analyze(p) }));
  const review = list(r);
  const requested = new Set(review.map((p) => p.url));
  const reReview = list(rr).filter((p) => !requested.has(p.url) && needsReReview(p));
  return {
    viewer: d.viewer,
    rateLimit: d.rateLimit,
    mine,
    review,
    reReview,
    followingPrs: followingRes.prs,
    followingTotal: followingRes.total,
    followingError: followingRes.error,
  };
}

async function fetchGoneNodes(ids, { runner = runGh } = {}) {
  if (!ids.length) return [];
  const res = await runner({ query: GONE_QUERY, variables: { ids } });
  return res.data?.nodes ?? [];
}

function cleanExcerpt(bodyText, maxLen = 240) {
  if (typeof bodyText !== 'string') return '';
  const collapsed = bodyText
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '';
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen - 1).trimEnd()}…` : collapsed;
}

const defaultBranchCache = new Map();

function normalizeMergedPr(n, defaultBranchOverride = null) {
  const baseBranch = n.baseRefName ?? null;
  const defaultBranch = defaultBranchOverride ?? n.repository?.defaultBranchRef?.name ?? null;
  return {
    id: n.id,
    url: n.url,
    number: n.number,
    title: n.title,
    branch: n.headRefName ?? null,
    baseBranch,
    defaultBranch,
    isDefaultBranch: !defaultBranch || !baseBranch || baseBranch === defaultBranch,
    repo: n.repository.nameWithOwner,
    author: n.author?.login ?? 'ghost',
    authorAvatar: n.author?.avatarUrl ?? null,
    isBot: isBotAuthor(n.author),
    mergedBy: n.mergedBy?.login ?? null,
    mergedAt: n.mergedAt,
    additions: n.additions ?? 0,
    deletions: n.deletions ?? 0,
    changedFiles: n.changedFiles ?? 0,
    labels: (n.labels?.nodes ?? []).map((l) => l?.name).filter(Boolean),
    ticket: extractTicket(n.title, n.headRefName),
    excerpt: cleanExcerpt(n.bodyText),
  };
}

async function resolveDefaultBranches(repoIds, { runner = runGh, cache = defaultBranchCache } = {}) {
  const missing = [...new Set(repoIds.filter((id) => id && !cache.has(id)))];
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    try {
      const res = await runner({ query: REPO_DEFAULT_BRANCH_QUERY, variables: { ids: chunk } });
      for (const node of res.data?.nodes ?? []) {
        if (node?.id && node.defaultBranchRef?.name) {
          cache.set(node.id, node.defaultBranchRef.name);
        }
      }
    } catch {
      // Best-effort: if lookup fails, PRs gracefully default to isDefaultBranch=true
    }
  }
  return cache;
}

async function fetchMergedDigest(digestFilter, { period = 'last-workday', maxPages = 4, runner = runGh, now = new Date(), branchCache = defaultBranchCache } = {}) {
  const range = computeDateRange(period, now);
  const q = `is:pr is:merged archived:false sort:updated-desc merged:${range.queryValue} ${digestFilter.trim()}`;
  const seen = new Set();
  const rawNodes = [];
  let after = null;
  let totalCount = 0;
  let truncated = false;
  let rateLimit = null;

  for (let page = 0; page < maxPages; page += 1) {
    const res = await runner({ query: DIGEST_QUERY, variables: { q, after } });
    const search = res.data?.search;
    if (res.data?.rateLimit) rateLimit = res.data.rateLimit;
    if (!search) break;
    totalCount = search.issueCount ?? totalCount;
    for (const n of search.nodes ?? []) {
      if (!n?.url || seen.has(n.url)) continue;
      seen.add(n.url);
      rawNodes.push(n);
    }
    const pageInfo = search.pageInfo;
    if (pageInfo?.hasNextPage && pageInfo?.endCursor) {
      if (page + 1 < maxPages) {
        after = pageInfo.endCursor;
      } else {
        truncated = true;
      }
    } else {
      break;
    }
  }

  const repoIds = rawNodes
    .filter((n) => !n.repository?.defaultBranchRef?.name && n.repository?.id)
    .map((n) => n.repository.id);
  if (repoIds.length) {
    await resolveDefaultBranches(repoIds, { runner, cache: branchCache });
  }

  const prs = rawNodes.map((n) => normalizeMergedPr(
    n,
    n.repository?.defaultBranchRef?.name ?? (n.repository?.id ? branchCache.get(n.repository.id) ?? null : null),
  ));

  prs.sort((a, b) => new Date(b.mergedAt || 0) - new Date(a.mergedAt || 0));

  return {
    period: range.period,
    from: range.from,
    to: range.to,
    filter: digestFilter.trim(),
    totalCount: Math.max(totalCount, prs.length),
    truncated,
    prs,
    rateLimit,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  MINE_QUERY,
  OTHERS_QUERY,
  GONE_QUERY,
  FOLLOWING_IDS_QUERY,
  FOLLOWING_QUERY,
  DIGEST_QUERY,
  REPO_DEFAULT_BRANCH_QUERY,
  GhError,
  classifyGhError,
  runGh,
  failedChecks,
  normalize,
  normalizeMergedPr,
  needsReReview,
  analyze,
  fetchFollowingPrs,
  fetchDashboardData,
  fetchGoneNodes,
  fetchMergedDigest,
};
