'use strict';
// Computes activity feed events and desktop notification candidates by comparing snapshots.

const { strings } = require('./i18n');
const { analyze } = require('./github');

function makeEvent(kind, p, message, extra = {}) {
  return {
    at: new Date().toISOString(),
    kind,
    url: p.url,
    repo: p.repo,
    number: p.number,
    title: p.title,
    message,
    ...extra,
  };
}

const checkNames = (checks) =>
  checks.slice(0, 2).map((c) => c.name).join(', ') + (checks.length > 2 ? ` +${checks.length - 2}` : '');

function describeReasons(reasons, p, t) {
  return reasons
    .map((r) => (r === 'ci' && p.failedChecks?.length ? t.ciWith(checkNames(p.failedChecks)) : (t.reasons[r] || r)))
    .join(', ');
}

const isUnsettled = (p) => p.mergeable === 'UNKNOWN' || p.mergeState === 'UNKNOWN';

// Replace UNKNOWN merge fields of `p` with those of `ref`, another snapshot of the same PR.
// Conflicts only depend on the commits; the merge state also depends on checks and reviews.
function fillMergeability(p, ref) {
  if (!ref || !p.headOid || p.headOid !== ref.headOid) return p;
  const sameGates = ['ci', 'reviewDecision', 'isDraft', 'unresolved'].every((k) => p[k] === ref[k]);
  const next = {
    ...p,
    mergeable: p.mergeable === 'UNKNOWN' ? ref.mergeable : p.mergeable,
    mergeState: p.mergeState === 'UNKNOWN' && sameGates ? ref.mergeState : p.mergeState,
  };
  return { ...next, ...analyze(next) };
}

// GitHub recomputes mergeability lazily: after each merge into the base branch, PRs report UNKNOWN
// until the next poll. Keep the last known values so they do not leave their column and come back,
// which would notify "ready" or "conflicts" again.
// `unsettled` lists PRs never known since the baseline, so that diff() can tell "now known" from
// "changed".
function settleMergeability(prev, mine) {
  const unsettled = new Set();
  const settled = mine.map((p) => {
    if (!isUnsettled(p)) return p;
    const old = prev?.mine.get(p.url);
    if (!prev || (prev.unsettled?.has(p.url) && old?.headOid === p.headOid)) unsettled.add(p.url);
    return fillMergeability(p, old);
  });
  return { mine: settled, unsettled };
}

function diff(prev, next, lang = 'en') {
  if (!prev) return []; // First poll: record baseline without notifying
  const t = strings(lang);
  const events = [];

  for (const p of next.mine) {
    let old = prev.mine.get(p.url);
    if (!old) continue;
    if (prev.unsettled?.has(p.url)) old = fillMergeability(old, p);

    let added = [];
    if (p.category !== old.category) {
      if (p.category === 'ready') events.push(makeEvent('ready', p, t.ready));
      if (p.category === 'fix') added = p.reasons;
    } else if (p.category === 'fix') {
      added = p.reasons.filter((r) => !old.reasons.includes(r));
    }

    if (added.length) {
      // Clicking a failing CI notification opens the first failing job's log directly
      const link = added.includes('ci') ? p.failedChecks?.[0]?.url : null;
      events.push(makeEvent('fix', p, t.fix(describeReasons(added, p, t)), link ? { link } : {}));
    }

    if (p.reviewDecision === 'APPROVED' && old.reviewDecision !== 'APPROVED' && p.category !== 'ready') {
      events.push(makeEvent('approved', p, t.approved));
    }

    if (p.unresolved > old.unresolved) {
      const n = p.unresolved - old.unresolved;
      events.push(makeEvent('comment', p, t.threads(n)));
    }
  }

  // Bot PRs show up in the activity feed without firing OS notifications
  const quiet = (p) => (p.isBot ? { notify: false } : {});
  for (const p of next.review) {
    if (!prev.review.has(p.url)) {
      events.push(makeEvent('review', p, t.review(p.author), quiet(p)));
    }
  }
  for (const p of next.reReview) {
    if (!prev.reReview.has(p.url)) {
      events.push(makeEvent('rereview', p, t.rereview(p.author), quiet(p)));
    }
  }

  return events;
}

// Build events for the viewer's PRs that left the open PR list.
function goneEvents(nodes, me, lang = 'en') {
  const t = strings(lang);
  const events = [];
  for (const n of nodes || []) {
    if (!n?.url || n.state === 'OPEN') continue;
    const p = { url: n.url, repo: n.repository.nameWithOwner, number: n.number, title: n.title };
    const by = n.merged ? n.mergedBy?.login : n.timelineItems?.nodes?.[0]?.actor?.login;
    const byOther = Boolean(by && by !== me);
    if (n.merged) {
      events.push(makeEvent('merged', p, t.merged(byOther ? by : null), { notify: byOther }));
    } else {
      events.push(makeEvent('closed', p, t.closed(byOther ? by : null), { notify: byOther }));
    }
  }
  return events;
}

module.exports = { diff, settleMergeability, goneEvents, describeReasons, checkNames };
