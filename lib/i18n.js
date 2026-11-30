'use strict';
// Server-side strings (events and notifications). UI strings live in public/app.js.

const STRINGS = {
  en: {
    reasons: { ci: 'CI failing', conflicts: 'Merge conflicts', changes: 'Changes requested', behind: 'Branch out of date' },
    ciWith: (names) => `CI failing (${names})`,
    ready: 'Ready to merge',
    fix: (what) => `Needs attention: ${what}`,
    approved: 'Approved',
    threads: (n) => (n > 1 ? `${n} new review threads` : 'New review thread'),
    review: (who) => `Review requested by ${who}`,
    rereview: (who) => `New commits since your review (${who})`,
    merged: (by) => (by ? `Merged by ${by}` : 'Merged'),
    closed: (by) => (by ? `Closed by ${by} without merging` : 'Closed without merging'),
    summary: (n) => `${n} updates on your PRs`,
    summaryBody: 'Open the dashboard for details',
    testBody: 'Notifications are working 🎉',
  },
  fr: {
    reasons: { ci: 'CI en échec', conflicts: 'Conflits', changes: 'Changes requested', behind: 'Branche en retard' },
    ciWith: (names) => `CI en échec (${names})`,
    ready: 'Prête à merger',
    fix: (what) => `À traiter : ${what}`,
    approved: 'Approuvée',
    threads: (n) => (n > 1 ? `${n} nouveaux fils de discussion` : 'Nouveau fil de discussion'),
    review: (who) => `Review demandée par ${who}`,
    rereview: (who) => `Nouveaux commits depuis ta review (${who})`,
    merged: (by) => (by ? `Mergée par ${by}` : 'Mergée'),
    closed: (by) => (by ? `Fermée par ${by} sans merge` : 'Fermée sans merge'),
    summary: (n) => `${n} changements sur tes PR`,
    summaryBody: 'Ouvre le dashboard pour le détail',
    testBody: 'Les notifications fonctionnent 🎉',
  },
};

const LANGS = Object.keys(STRINGS);
const strings = (lang) => STRINGS[lang] || STRINGS.en;

module.exports = { strings, LANGS };
