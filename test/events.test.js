'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { diff, settleMergeability, goneEvents } = require('../lib/events');
const { analyze } = require('../lib/github');

function pr(overrides = {}) {
  return {
    url: 'https://example.com/acme/web-app/pull/42',
    repo: 'acme/web-app',
    number: 42,
    title: 'Add metrics endpoint',
    author: 'alice',
    isBot: false,
    category: 'waiting',
    reasons: [],
    reviewDecision: 'REVIEW_REQUIRED',
    unresolved: 0,
    failedChecks: [],
    ...overrides,
  };
}

function snap({ mine = [], review = [], reReview = [] } = {}) {
  return {
    mine: new Map(mine.map((p) => [p.url, p])),
    review: new Set(review.map((p) => p.url)),
    reReview: new Set(reReview.map((p) => p.url)),
  };
}

describe('settleMergeability', () => {
  const mk = (overrides = {}) => {
    const p = pr({ headOid: 'sha-1', ci: 'SUCCESS', isDraft: false, reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', mergeState: 'CLEAN', ...overrides });
    return { ...p, ...analyze(p) };
  };
  const UNKNOWN = { mergeable: 'UNKNOWN', mergeState: 'UNKNOWN' };
  const CONFLICT = { mergeable: 'CONFLICTING', mergeState: 'DIRTY' };

  // Runs successive polls of a single PR and returns the messages and final category.
  const play = (...polls) => {
    let prev = null;
    const messages = [];
    for (const p of polls) {
      const { mine, unsettled } = settleMergeability(prev, [p]);
      messages.push(...diff(prev, { mine, review: [], reReview: [] }, 'en').map((e) => e.message));
      prev = { ...snap({ mine }), unsettled };
    }
    return { messages, category: [...prev.mine.values()][0].category };
  };

  it('does not notify again when GitHub recomputes mergeability', () => {
    assert.deepEqual(play(mk(), mk(UNKNOWN), mk()), { messages: [], category: 'ready' });
    assert.deepEqual(play(mk(CONFLICT), mk(UNKNOWN), mk(UNKNOWN), mk(CONFLICT)), { messages: [], category: 'fix' });
    assert.equal(play(mk(), mk(UNKNOWN)).category, 'ready');
  });

  it('does not notify when mergeability was still unknown at startup', () => {
    assert.deepEqual(play(mk(UNKNOWN), mk()).messages, []);
    assert.deepEqual(play(mk(UNKNOWN), mk(UNKNOWN), mk(CONFLICT)).messages, []);
  });

  it('still notifies real changes seen through an UNKNOWN poll', () => {
    assert.deepEqual(play(mk(), mk(UNKNOWN), mk(CONFLICT)).messages, ['Needs attention: Merge conflicts']);
    assert.deepEqual(play(mk(CONFLICT), mk({ ...UNKNOWN, headOid: 'sha-2' }), mk({ headOid: 'sha-2' })).messages, ['Ready to merge']);
    assert.deepEqual(play(mk({ ...UNKNOWN, ci: 'PENDING' }), mk()).messages, ['Ready to merge']);
  });

  it('does not keep a PR ready when its checks or reviews changed', () => {
    assert.equal(play(mk(), mk({ ...UNKNOWN, ci: 'PENDING' })).category, 'waiting');
    assert.equal(play(mk(), mk({ ...UNKNOWN, reviewDecision: 'REVIEW_REQUIRED' })).category, 'waiting');
  });
});

describe('diff', () => {
  it('returns no events on initial poll (prev is null)', () => {
    const events = diff(null, { mine: [pr()], review: [], reReview: [] }, 'en');
    assert.deepEqual(events, []);
  });

  it('emits fix event with failing job names and link to first job log', () => {
    const before = pr({ category: 'waiting', reasons: [] });
    const after = pr({
      category: 'fix',
      reasons: ['ci'],
      failedChecks: [
        { name: 'unit-tests', url: 'https://example.com/acme/web-app/actions/runs/1/job/1' },
        { name: 'lint', url: 'https://example.com/acme/web-app/actions/runs/1/job/2' },
        { name: 'e2e', url: 'https://example.com/acme/web-app/actions/runs/1/job/3' },
      ],
    });

    const eventsEn = diff(snap({ mine: [before] }), { mine: [after], review: [], reReview: [] }, 'en');
    assert.equal(eventsEn.length, 1);
    assert.equal(eventsEn[0].kind, 'fix');
    assert.equal(eventsEn[0].message, 'Needs attention: CI failing (unit-tests, lint +1)');
    assert.equal(eventsEn[0].link, 'https://example.com/acme/web-app/actions/runs/1/job/1');

    const eventsFr = diff(snap({ mine: [before] }), { mine: [after], review: [], reReview: [] }, 'fr');
    assert.equal(eventsFr[0].message, 'À traiter : CI en échec (unit-tests, lint +1)');
    assert.equal(eventsFr[0].link, 'https://example.com/acme/web-app/actions/runs/1/job/1');
  });

  it('only notifies newly added reasons when PR was already in fix', () => {
    const before = pr({ category: 'fix', reasons: ['ci'] });
    const after = pr({ category: 'fix', reasons: ['ci', 'conflicts'] });

    const events = diff(snap({ mine: [before] }), { mine: [after], review: [], reReview: [] }, 'en');
    assert.equal(events.length, 1);
    assert.equal(events[0].message, 'Needs attention: Merge conflicts');
    assert.equal(events[0].link, undefined);
  });

  it('emits ready, approved (only if not ready), and unresolved threads events', () => {
    const p1Before = pr({ url: 'https://example.com/acme/web-app/pull/1', category: 'waiting', reviewDecision: 'REVIEW_REQUIRED' });
    const p1After = pr({ url: 'https://example.com/acme/web-app/pull/1', category: 'ready', reviewDecision: 'APPROVED' });

    const p2Before = pr({ url: 'https://example.com/acme/web-app/pull/2', category: 'waiting', reviewDecision: 'REVIEW_REQUIRED', unresolved: 1 });
    const p2After = pr({ url: 'https://example.com/acme/web-app/pull/2', category: 'waiting', reviewDecision: 'APPROVED', unresolved: 3 });

    const events = diff(
      snap({ mine: [p1Before, p2Before] }),
      { mine: [p1After, p2After], review: [], reReview: [] },
      'en',
    );

    // p1 became ready + approved -> only "ready" (no redundant "approved")
    assert.equal(events.filter((e) => e.url === p1After.url).length, 1);
    assert.equal(events[0].kind, 'ready');
    assert.equal(events[0].message, 'Ready to merge');

    // p2 got approved while still waiting + 2 new threads
    const p2Events = events.filter((e) => e.url === p2After.url);
    assert.deepEqual(p2Events.map((e) => e.kind), ['approved', 'comment']);
    assert.equal(p2Events[1].message, '2 new review threads');
  });

  it('silences notifications for bot review requests while keeping human ones active', () => {
    const humanPr = pr({ url: 'https://example.com/acme/web-app/pull/50', author: 'alice', isBot: false });
    const botPr = pr({ url: 'https://example.com/acme/web-app/pull/51', author: 'dependabot', isBot: true });

    const events = diff(snap(), { mine: [], review: [humanPr, botPr], reReview: [] }, 'en');
    assert.equal(events.length, 2);

    assert.equal(events[0].kind, 'review');
    assert.equal(events[0].message, 'Review requested by alice');
    assert.notEqual(events[0].notify, false);

    assert.equal(events[1].kind, 'review');
    assert.equal(events[1].message, 'Review requested by dependabot');
    assert.equal(events[1].notify, false);
  });

  it('emits re-review events for new commits and mutes bots', () => {
    const humanRr = pr({ url: 'https://example.com/acme/web-app/pull/60', author: 'bob', isBot: false });
    const botRr = pr({ url: 'https://example.com/acme/web-app/pull/61', author: 'dependabot', isBot: true });

    const events = diff(snap(), { mine: [], review: [], reReview: [humanRr, botRr] }, 'fr');
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, 'rereview');
    assert.equal(events[0].message, 'Nouveaux commits depuis ta review (bob)');
    assert.notEqual(events[0].notify, false);
    assert.equal(events[1].notify, false);
  });
});

describe('goneEvents', () => {
  const baseNode = {
    url: 'https://example.com/acme/web-app/pull/77',
    number: 77,
    title: 'Clean up parser',
    repository: { nameWithOwner: 'acme/web-app' },
  };

  it('handles merged by me (no notification) and merged by another user (notifies)', () => {
    const nodes = [
      { ...baseNode, state: 'MERGED', merged: true, mergedBy: { login: 'alex' } },
      { ...baseNode, url: 'https://example.com/acme/web-app/pull/78', number: 78, state: 'MERGED', merged: true, mergedBy: { login: 'alice' } },
    ];

    const en = goneEvents(nodes, 'alex', 'en');
    assert.equal(en.length, 2);
    assert.equal(en[0].kind, 'merged');
    assert.equal(en[0].message, 'Merged');
    assert.equal(en[0].notify, false);
    assert.equal(en[1].message, 'Merged by alice');
    assert.equal(en[1].notify, true);

    const fr = goneEvents(nodes, 'alex', 'fr');
    assert.equal(fr[0].message, 'Mergée');
    assert.equal(fr[1].message, 'Mergée par alice');
  });

  it('handles closed without merge by me vs someone else and ignores OPEN nodes', () => {
    const nodes = [
      { ...baseNode, state: 'OPEN', merged: false },
      null,
      { ...baseNode, state: 'CLOSED', merged: false, timelineItems: { nodes: [{ actor: { login: 'alex' } }] } },
      { ...baseNode, url: 'https://example.com/acme/web-app/pull/79', number: 79, state: 'CLOSED', merged: false, timelineItems: { nodes: [{ actor: { login: 'bob' } }] } },
    ];

    const events = goneEvents(nodes, 'alex', 'en');
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, 'closed');
    assert.equal(events[0].message, 'Closed without merging');
    assert.equal(events[0].notify, false);
    assert.equal(events[1].message, 'Closed by bob without merging');
    assert.equal(events[1].notify, true);
  });
});
