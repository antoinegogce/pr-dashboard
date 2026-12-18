'use strict';
// Helpers for the Daily Digest ("merged PRs" press review):
// date-range computation (last workday, today, 7 days), scope validation,
// bot detection, and generic ticket-key extraction.

const DIGEST_PERIODS = ['last-workday', 'today', '7d'];

// Requires at least one scoping GitHub search qualifier so we never run an
// unscoped `is:pr is:merged` query across all of public GitHub.
const SCOPE_QUALIFIER_RE = /(?:^|\s)(?:org|repo|user|owner):[^\s]+/i;

// Common bot login patterns beyond GitHub GraphQL's `author.__typename === 'Bot'`.
const BOT_LOGIN_RE = /(?:\[bot\]$|-bot$|^dependabot$|^renovate$|^github-actions$|^snyk-bot$|^codecov$|^pre-commit-ci$)/i;

// Tech standards / identifiers that match `[A-Z]+-\d+` but are not issue tracker keys.
const NON_TICKET_PREFIXES = new Set([
  'UTF', 'ISO', 'SHA', 'MD', 'RFC', 'HTTP', 'HTTPS', 'TLS', 'SSL',
  'AES', 'RSA', 'EC', 'CVE', 'CWE', 'WCAG', 'ANSI', 'ASCII', 'IEEE', 'MIME',
]);

// Generic branch prefixes that should not be treated as ticket keys when scanning branch names.
const NON_TICKET_BRANCH_PREFIXES = new Set([
  ...NON_TICKET_PREFIXES,
  'PR', 'FIX', 'FEAT', 'BUG', 'ISSUE', 'RC', 'REL', 'RELEASE',
  'STAGE', 'STEP', 'PART', 'TEST', 'DEV', 'PROD', 'QA', 'HOTFIX', 'CHORE',
]);

const TITLE_TICKET_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g;
const BRANCH_TICKET_RE = /(?:^|[^a-z0-9])([a-z][a-z0-9]{1,9}-\d{2,7})(?:$|[^a-z0-9])/gi;

function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(base, delta) {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta);
}

// Compute the inclusive [from, to] YYYY-MM-DD range for a digest period in local time.
// For `last-workday`:
//   Tue-Fri -> yesterday
//   Mon     -> Friday..Sunday (captures Friday + weekend merges)
//   Sun     -> Friday..Saturday
//   Sat     -> Friday
function computeDateRange(period = 'last-workday', now = new Date()) {
  const p = DIGEST_PERIODS.includes(period) ? period : 'last-workday';
  const ref = now instanceof Date ? now : new Date(now);
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());

  let fromDate;
  let toDate;

  if (p === 'today') {
    fromDate = today;
    toDate = today;
  } else if (p === '7d') {
    fromDate = addDays(today, -6);
    toDate = today;
  } else {
    const dow = today.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    if (dow === 1) {
      fromDate = addDays(today, -3); // Friday
      toDate = addDays(today, -1); // Sunday
    } else if (dow === 0) {
      fromDate = addDays(today, -2); // Friday
      toDate = addDays(today, -1); // Saturday
    } else {
      fromDate = addDays(today, -1); // Yesterday (Fri on Sat, Mon-Thu on Tue-Fri)
      toDate = addDays(today, -1);
    }
  }

  const from = formatLocalDate(fromDate);
  const to = formatLocalDate(toDate);
  return {
    period: p,
    from,
    to,
    queryValue: from === to ? from : `${from}..${to}`,
  };
}

function hasDigestScope(filter) {
  return typeof filter === 'string' && SCOPE_QUALIFIER_RE.test(filter.trim());
}

function resolveDigestFilter(config) {
  const explicit = String(config?.digestFilter || '').trim();
  if (explicit) return hasDigestScope(explicit) ? explicit : '';
  const fallback = String(config?.filter || '').trim();
  return hasDigestScope(fallback) ? fallback : '';
}

function isBotAuthor(author) {
  if (!author) return false;
  if (author.__typename === 'Bot') return true;
  const login = typeof author === 'string' ? author : author.login;
  return Boolean(login && BOT_LOGIN_RE.test(String(login)));
}

function extractTicket(title, branch = null) {
  if (typeof title === 'string' && title) {
    TITLE_TICKET_RE.lastIndex = 0;
    let m;
    while ((m = TITLE_TICKET_RE.exec(title)) !== null) {
      const key = m[1];
      const prefix = key.slice(0, key.indexOf('-'));
      if (prefix.length >= 2 && !NON_TICKET_PREFIXES.has(prefix)) return key;
    }
  }
  if (typeof branch === 'string' && branch) {
    BRANCH_TICKET_RE.lastIndex = 0;
    let m;
    while ((m = BRANCH_TICKET_RE.exec(branch)) !== null) {
      const key = m[1].toUpperCase();
      const prefix = key.slice(0, key.indexOf('-'));
      if (prefix.length >= 2 && !NON_TICKET_BRANCH_PREFIXES.has(prefix) && !/^V\d+$/.test(prefix)) {
        return key;
      }
    }
  }
  return null;
}

module.exports = {
  DIGEST_PERIODS,
  formatLocalDate,
  computeDateRange,
  hasDigestScope,
  resolveDigestFilter,
  isBotAuthor,
  extractTicket,
};
