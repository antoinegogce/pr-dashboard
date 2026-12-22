'use strict';
// Frontend renderer for PR Dashboard. Uses strict DOM APIs and CSS classes (no inline styles/scripts).

const UI = {
  en: {
    locale: 'en-US',
    loading: 'Loading…',
    refresh: 'Refresh',
    refreshTitle: 'Refresh now (R)',
    themeLabel: { light: 'Theme: Light', dark: 'Theme: Dark' },
    updatedAt: (time, secs) => `Updated at ${time} · every ${secs}s`,
    quotaTooltip: (rem, cost) => `GitHub API quota: ${rem} remaining (last query cost: ${cost})`,
    quotaLow: (rem) => ` · low API quota (${rem})`,
    fetchError: (err) => `Error during last update:\n${err}`,
    unreachable: (msg) => `Cannot reach local server (${msg}). Is it running?`,
    filterLabel: 'Filter by repository',
    allRepos: 'All repos',
    searchPlaceholder: 'Search title, #number, branch, ticket, @author…',
    searchLabel: 'Search pull requests',
    searchClear: 'Clear search',
    ticketOpenTitle: (key) => `Open ${key}`,
    ticketFilterTitle: (key) => `Filter all PRs for ${key}`,
    reviewTitle: (n) => `Waiting for your review (${n})`,
    reviewEmpty: 'Nobody is waiting on you 🎉',
    botsTitle: (n) => `Bots (${n})`,
    rereviewTitle: (n) => `Needs re-review (${n})`,
    rereviewEmpty: 'No new commits on PRs you reviewed.',
    mineTitle: (n) => `My PRs (${n})`,
    followingTitle: (prs, users, hidden) => (users
      ? `Following (${prs} PR${prs === 1 ? '' : 's'} · ${users} ${users === 1 ? 'person' : 'people'}${hidden > 0 ? ` · ${hidden} not loaded` : ''})`
      : 'Following (0)'),
    followingPlaceholder: '@username',
    followingInputLabel: 'GitHub username to follow',
    followingAdd: 'Follow',
    followingAdding: 'Adding…',
    followingRemove: (u) => `Unfollow @${u}`,
    followingFilter: (u) => `Filter by @${u}`,
    followingEmptyUsers: 'Add a @username above to track their open PRs.',
    followingEmptyPrs: 'No open PRs from followed users.',
    followingEmptyUser: (u) => `No open PRs for @${u}.`,
    followingBy: (author, when) => `by ${author} · updated ${when}`,
    followingInvalid: 'Enter a valid GitHub username (e.g. @alice).',
    activityTitle: 'Recent activity',
    activityEmpty: 'Nothing yet. Changes will appear here (and as desktop notifications).',
    copyLinkTitle: 'Copy PR link',
    copied: 'Copied',
    openInIde: (name) => `Open repository in ${name}`,
    claudeReview: 'Review',
    claudeReviewTitle: (name) => `Open ${name} to review this PR`,
    claudeFix: 'Fix',
    claudeFixTitle: (name) => `Open ${name} to fix this PR`,
    ghRerunTitle: 'Rerun failed GitHub Actions jobs',
    ghUpdateBranchTitle: 'Update branch with base branch',
    ghReady: 'Ready',
    ghReadyTitle: 'Mark PR as ready for review',
    ghDraftTitle: 'Convert PR to draft',
    actionLaunched: 'Launched',
    actionDone: 'Done',
    updateLabel: (n) => `Update (${n})`,
    updating: 'Updating…',
    restarting: 'Restarting…',
    updateDirtyTitle: (n) => `${n} new commit(s) available, but local uncommitted changes were detected — run git pull manually.`,
    updateTooltip: (n, commits) => {
      const header = `${n} new commit${n > 1 ? 's' : ''} available — click to pull and restart`;
      if (!commits?.length) return header;
      return `${header}\n\n${commits.map((c) => `${c.sha ? `${c.sha} ` : ''}${c.subject}`).join('\n')}`;
    },
    settingsTitle: 'Settings',
    settingsGeneral: 'General',
    settingsLocal: 'Local actions',
    settingsLang: 'Language',
    settingsLangAuto: 'Auto (system)',
    settingsPoll: 'Poll interval (s)',
    settingsStale: 'Stale threshold (d)',
    settingsFilter: 'GitHub search filter',
    settingsTicketUrl: 'Ticket URL template',
    settingsTicketUrlHint: 'Optional, e.g. https://jira.example.com/browse/{key} — makes ticket pills clickable.',
    settingsDigestFilter: 'Daily digest scope',
    settingsDigestFilterHint: 'e.g. org:acme (falls back to main filter if it contains org: or repo:)',
    settingsDigestAi: 'Daily digest AI summary',
    settingsDigestAiOff: 'Disabled',
    settingsDigestAiHint: 'Runs locally via your authenticated CLI with no write/shell tools and caches once per day.',
    settingsNotify: 'Desktop notifications',
    settingsIde: 'IDE',
    settingsIdeNone: 'Disabled',
    settingsActionAi: 'AI CLI buttons (Review / Fix)',
    settingsActionAiOff: 'Disabled',
    settingsGhActions: 'GitHub quick actions (Rerun CI / Update branch / Ready-Draft)',
    settingsReposDirs: 'Local repository folders (one per line)',
    settingsReposHint: (n) => (n > 0
      ? `${n} local git repositor${n > 1 ? 'ies' : 'y'} detected.`
      : 'No local repositories detected yet (e.g. ~/dev).'),
    settingsDemoNote: 'Demo mode: settings are read-only and will not modify your local config.',
    settingsUpdates: 'Updates',
    settingsUpdateCheck: 'Check for updates',
    settingsUpdateChecking: 'Checking…',
    settingsUpdateUpToDate: 'Up to date.',
    settingsUpdateAvailable: (n) => `${n} new commit${n > 1 ? 's' : ''} available.`,
    settingsUpdateDirty: (n) => `${n} new commit${n > 1 ? 's' : ''} available, but local uncommitted changes block auto-update.`,
    settingsUpdateUnsupported: 'Git updates are unavailable (not a git clone with upstream, or demo mode).',
    settingsUpdateApply: 'Update now',
    settingsCancel: 'Cancel',
    settingsSave: 'Save',
    settingsSaving: 'Saving…',
    settingsClose: 'Close',
    columns: {
      ready: 'Ready to merge',
      fix: 'Needs attention',
      waiting: 'Waiting',
      draft: 'Drafts',
    },
    myReview: {
      APPROVED: ['ok', 'You approved'],
      CHANGES_REQUESTED: ['ko', 'You requested changes'],
      COMMENTED: ['neutral', 'You commented'],
      DISMISSED: ['neutral', 'Your review was dismissed'],
      fallback: ['neutral', 'You reviewed'],
    },
    agoNow: 'just now',
    agoMin: (n) => `${n}m ago`,
    agoHour: (n) => `${n}h ago`,
    agoDay: (n) => `${n}d ago`,
    ciOk: 'CI ✓',
    ciPending: 'CI running',
    ciFail: 'CI ✗',
    openLog: (name) => `${name} — open log`,
    approved: 'Approved',
    approvedCount: (n) => (n > 1 ? `Approved (${n})` : 'Approved'),
    partialApprovals: (n) => `${n} ✓`,
    approvedByTitle: (list) => `Approved by ${list.join(', ')}`,
    changesRequested: 'Changes requested',
    reviewRequired: 'Review required',
    conflicts: 'Merge conflicts',
    behind: 'Branch out of date',
    unresolved: (n) => (n > 1 ? `${n} unresolved threads` : '1 unresolved thread'),
    idle: (d) => `Idle for ${d}d`,
    waitingOn: (list) => `Waiting: ${list}`,
    updated: (when) => `updated ${when}`,
    requestedBy: (author, when) => `by ${author} · requested ${when}`,
    waitingSince: (d) => `Waiting ${d}d`,
    draft: 'Draft',
    newCommits: (author, when) => `by ${author} · new commits ${when}`,
    tabDashboard: 'Dashboard',
    tabDigest: 'Daily digest',
    digestPeriodWorkday: 'Last workday',
    digestPeriodToday: 'Today',
    digestPeriod7d: 'Last 7 days',
    digestGroupRepo: 'By repo',
    digestGroupTicket: 'By ticket',
    digestDefaultBranch: 'Default branch',
    digestDefaultBranchTitle: (hidden) => (hidden > 0
      ? `Only PRs merged into each repo's default branch (${hidden} merged into other branches hidden)`
      : "Only PRs merged into each repo's default branch"),
    digestLocalOnly: (n) => `Local repos (${n})`,
    digestCopyMd: 'Copy Markdown',
    digestStatPrs: 'Merged PRs',
    digestStatRepos: 'Repositories',
    digestStatAuthors: 'Authors',
    digestStatDiff: 'Diff',
    digestStatBots: 'Bots',
    digestNoTicket: 'No ticket',
    digestMeta: (range, filter, when) => `${range} · ${filter}${when ? ` · fetched at ${when}` : ''}`,
    digestTruncated: (shown, total) => `Showing ${shown} of ${total} merged PRs for this period (limit reached). Narrow the scope or period to see everything.`,
    digestEmpty: 'No merged pull requests for this period.',
    digestEmptyFiltered: 'No merged pull requests match the current filter.',
    digestUnconfigured: 'Configure a GitHub scope (for example org:acme) to see merged pull requests from the last workday.',
    digestOpenSettings: 'Open settings',
    digestMergedBy: (who) => `merged by ${who}`,
    digestPrCount: (n) => `${n} PR${n > 1 ? 's' : ''}`,
    digestRepoCount: (n) => `${n} repo${n > 1 ? 's' : ''}`,
    digestMdHeading: (range) => `# Daily PR Digest (${range})`,
    digestMdBotsLine: (n) => `_Bots: ${n} automated PR${n > 1 ? 's' : ''} merged._`,
    digestAiTitle: 'AI press review',
    digestAiProviderLabel: { claude: 'Claude Code', agent: 'Cursor Agent' },
    digestAiGeneratedAt: (when) => `generated at ${when}`,
    digestAiRegenerate: 'Regenerate',
    digestAiRetry: 'Retry',
    digestAiGenerating: 'Writing press review summary…',
    digestAiDisabled: 'Enable the local AI summary in Settings to get a written press-review paragraph of what was merged.',
  },
  fr: {
    locale: 'fr-FR',
    loading: 'Chargement…',
    refresh: 'Rafraîchir',
    refreshTitle: 'Rafraîchir maintenant (R)',
    themeLabel: { light: 'Thème : Clair', dark: 'Thème : Sombre' },
    updatedAt: (time, secs) => `Mis à jour à ${time} · toutes les ${secs} s`,
    quotaTooltip: (rem, cost) => `Quota API GitHub : ${rem} restants (coût de la dernière requête : ${cost})`,
    quotaLow: (rem) => ` · quota API bas (${rem})`,
    fetchError: (err) => `Erreur lors de la dernière mise à jour :\n${err}`,
    unreachable: (msg) => `Impossible de joindre le serveur local (${msg}). Il est lancé ?`,
    filterLabel: 'Filtrer par dépôt',
    allRepos: 'Tous les repos',
    searchPlaceholder: 'Chercher titre, #numéro, branche, ticket, @auteur…',
    searchLabel: 'Rechercher dans les PR',
    searchClear: 'Effacer la recherche',
    ticketOpenTitle: (key) => `Ouvrir ${key}`,
    ticketFilterTitle: (key) => `Filtrer toutes les PR du ticket ${key}`,
    reviewTitle: (n) => `On m'attend en review (${n})`,
    reviewEmpty: 'Personne ne t’attend 🎉',
    botsTitle: (n) => `Bots (${n})`,
    rereviewTitle: (n) => `À re-reviewer (${n})`,
    rereviewEmpty: 'Aucun nouveau commit sur les PR que tu as reviewées.',
    mineTitle: (n) => `Mes PR (${n})`,
    followingTitle: (prs, users, hidden) => (users
      ? `Personnes suivies (${prs} PR · ${users}${hidden > 0 ? ` · ${hidden} non chargée${hidden > 1 ? 's' : ''}` : ''})`
      : 'Personnes suivies (0)'),
    followingPlaceholder: '@utilisateur',
    followingInputLabel: 'Compte GitHub à suivre',
    followingAdd: 'Suivre',
    followingAdding: 'Chargement…',
    followingRemove: (u) => `Ne plus suivre @${u}`,
    followingFilter: (u) => `Filtrer sur @${u}`,
    followingEmptyUsers: 'Ajoute un compte @utilisateur ci-dessus pour suivre ses PR ouvertes.',
    followingEmptyPrs: 'Aucune PR ouverte chez les personnes suivies.',
    followingEmptyUser: (u) => `Aucune PR ouverte pour @${u}.`,
    followingBy: (author, when) => `par ${author} · mise à jour ${when}`,
    followingInvalid: 'Saisis un nom d’utilisateur GitHub valide (ex. @alice).',
    activityTitle: 'Activité récente',
    activityEmpty: 'Rien pour l’instant. Les changements apparaîtront ici (et en notification).',
    copyLinkTitle: 'Copier le lien de la PR',
    copied: 'Copié',
    openInIde: (name) => `Ouvrir le dépôt dans ${name}`,
    claudeReview: 'Review',
    claudeReviewTitle: (name) => `Lancer ${name} pour reviewer cette PR`,
    claudeFix: 'Fix',
    claudeFixTitle: (name) => `Lancer ${name} pour corriger cette PR`,
    ghRerunTitle: 'Relancer les jobs GitHub Actions en échec',
    ghUpdateBranchTitle: 'Mettre la branche à jour avec la branche de base',
    ghReady: 'Prête',
    ghReadyTitle: 'Marquer la PR prête pour review',
    ghDraftTitle: 'Passer la PR en draft',
    actionLaunched: 'Lancé',
    actionDone: 'Fait',
    updateLabel: (n) => `Mettre à jour (${n})`,
    updating: 'Mise à jour…',
    restarting: 'Redémarrage…',
    updateDirtyTitle: (n) => `${n} nouveau(x) commit(s) disponible(s), mais des modifications locales non commitées sont présentes — fais git pull manuellement.`,
    updateTooltip: (n, commits) => {
      const header = `${n} nouveau${n > 1 ? 'x' : ''} commit${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''} — cliquer pour mettre à jour et redémarrer`;
      if (!commits?.length) return header;
      return `${header}\n\n${commits.map((c) => `${c.sha ? `${c.sha} ` : ''}${c.subject}`).join('\n')}`;
    },
    settingsTitle: 'Paramètres',
    settingsGeneral: 'Général',
    settingsLocal: 'Actions locales',
    settingsLang: 'Langue',
    settingsLangAuto: 'Auto (système)',
    settingsPoll: 'Rafraîchissement (s)',
    settingsStale: 'Inactivité (j)',
    settingsFilter: 'Filtre de recherche GitHub',
    settingsTicketUrl: 'Modèle d’URL de ticket',
    settingsTicketUrlHint: 'Optionnel, ex. https://jira.example.com/browse/{key} — rend les pilules de ticket cliquables.',
    settingsDigestFilter: 'Périmètre Revue de presse',
    settingsDigestFilterHint: 'ex. org:acme (utilise le filtre principal s’il contient org: ou repo:)',
    settingsDigestAi: 'Résumé IA de la revue de presse',
    settingsDigestAiOff: 'Désactivé',
    settingsDigestAiHint: 'Exécuté localement via ta CLI authentifiée sans outils d’écriture, mis en cache une fois par jour.',
    settingsNotify: 'Notifications bureau',
    settingsIde: 'IDE',
    settingsIdeNone: 'Désactivé',
    settingsActionAi: 'Boutons CLI IA (Review / Fix)',
    settingsActionAiOff: 'Désactivé',
    settingsGhActions: 'Actions rapides GitHub (Relancer CI / Maj branche / Ready-Draft)',
    settingsReposDirs: 'Dossiers de dépôts locaux (un par ligne)',
    settingsReposHint: (n) => (n > 0
      ? `${n} dépôt${n > 1 ? 's' : ''} git local${n > 1 ? 'aux' : ''} détecté${n > 1 ? 's' : ''}.`
      : 'Aucun dépôt local détecté pour l’instant (ex. ~/dev).'),
    settingsDemoNote: 'Mode démo : paramètres en lecture seule (aucune modification sur disque).',
    settingsUpdates: 'Mises à jour',
    settingsUpdateCheck: 'Vérifier',
    settingsUpdateChecking: 'Vérification…',
    settingsUpdateUpToDate: 'À jour.',
    settingsUpdateAvailable: (n) => `${n} nouveau${n > 1 ? 'x' : ''} commit${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''}.`,
    settingsUpdateDirty: (n) => `${n} nouveau${n > 1 ? 'x' : ''} commit${n > 1 ? 's' : ''} dispo, mais des modifications locales non commitées bloquent la mise à jour auto.`,
    settingsUpdateUnsupported: 'Mises à jour git indisponibles (hors dépôt git suivi ou mode démo).',
    settingsUpdateApply: 'Mettre à jour',
    settingsCancel: 'Annuler',
    settingsSave: 'Enregistrer',
    settingsSaving: 'Enregistrement…',
    settingsClose: 'Fermer',
    columns: {
      ready: 'Prêtes à merger',
      fix: 'À traiter',
      waiting: 'En attente',
      draft: 'Drafts',
    },
    myReview: {
      APPROVED: ['ok', 'Tu avais approuvé'],
      CHANGES_REQUESTED: ['ko', 'Tu avais demandé des changements'],
      COMMENTED: ['neutral', 'Tu avais commenté'],
      DISMISSED: ['neutral', 'Ta review a été invalidée'],
      fallback: ['neutral', 'Tu avais reviewé'],
    },
    agoNow: 'à l’instant',
    agoMin: (n) => `il y a ${n} min`,
    agoHour: (n) => `il y a ${n} h`,
    agoDay: (n) => `il y a ${n} j`,
    ciOk: 'CI ✓',
    ciPending: 'CI en cours',
    ciFail: 'CI ✗',
    openLog: (name) => `${name} — ouvrir le log`,
    approved: 'Approuvée',
    approvedCount: (n) => (n > 1 ? `Approuvée (${n})` : 'Approuvée'),
    partialApprovals: (n) => `${n} ✓`,
    approvedByTitle: (list) => `Approuvée par ${list.join(', ')}`,
    changesRequested: 'Changes requested',
    reviewRequired: 'Review requise',
    conflicts: 'Conflits',
    behind: 'Branche en retard',
    unresolved: (n) => (n > 1 ? `${n} fils non résolus` : '1 fil non résolu'),
    idle: (d) => `Rien depuis ${d} j`,
    waitingOn: (list) => `Attend : ${list}`,
    updated: (when) => `mise à jour ${when}`,
    requestedBy: (author, when) => `par ${author} · demandée ${when}`,
    waitingSince: (d) => `En attente depuis ${d} j`,
    draft: 'Draft',
    newCommits: (author, when) => `par ${author} · nouveaux commits ${when}`,
    tabDashboard: 'Dashboard',
    tabDigest: 'Revue de presse',
    digestPeriodWorkday: 'Dernier jour ouvré',
    digestPeriodToday: 'Aujourd’hui',
    digestPeriod7d: '7 jours',
    digestGroupRepo: 'Par dépôt',
    digestGroupTicket: 'Par ticket',
    digestDefaultBranch: 'Branche par défaut',
    digestDefaultBranchTitle: (hidden) => (hidden > 0
      ? `Uniquement les PRs mergées sur la branche par défaut de chaque dépôt (${hidden} mergée${hidden > 1 ? 's' : ''} sur d'autres branches masquée${hidden > 1 ? 's' : ''})`
      : 'Uniquement les PRs mergées sur la branche par défaut de chaque dépôt'),
    digestLocalOnly: (n) => `Mes repos locaux (${n})`,
    digestCopyMd: 'Copier Markdown',
    digestStatPrs: 'PRs mergées',
    digestStatRepos: 'Dépôts',
    digestStatAuthors: 'Auteurs',
    digestStatDiff: 'Diff',
    digestStatBots: 'Bots',
    digestNoTicket: 'Sans ticket',
    digestMeta: (range, filter, when) => `${range} · ${filter}${when ? ` · actualisé à ${when}` : ''}`,
    digestTruncated: (shown, total) => `Affichage de ${shown} sur ${total} PRs mergées pour cette période (limite atteinte). Affine le périmètre ou la période pour tout voir.`,
    digestEmpty: 'Aucune PR mergée sur cette période.',
    digestEmptyFiltered: 'Aucune PR mergée ne correspond au filtre actif.',
    digestUnconfigured: 'Configure un périmètre GitHub (par exemple org:acme) pour afficher les PRs mergées du dernier jour ouvré.',
    digestOpenSettings: 'Ouvrir les paramètres',
    digestMergedBy: (who) => `mergée par ${who}`,
    digestPrCount: (n) => `${n} PR${n > 1 ? 's' : ''}`,
    digestRepoCount: (n) => `${n} dépôt${n > 1 ? 's' : ''}`,
    digestMdHeading: (range) => `# Revue de presse PR (${range})`,
    digestMdBotsLine: (n) => `_Bots : ${n} PR${n > 1 ? 's' : ''} automatisée${n > 1 ? 's' : ''} mergée${n > 1 ? 's' : ''}._`,
    digestAiTitle: 'Résumé IA',
    digestAiProviderLabel: { claude: 'Claude Code', agent: 'Cursor Agent' },
    digestAiGeneratedAt: (when) => `généré à ${when}`,
    digestAiRegenerate: 'Régénérer',
    digestAiRetry: 'Réessayer',
    digestAiGenerating: 'Rédaction de la revue de presse en cours…',
    digestAiDisabled: 'Active le résumé IA local dans les Paramètres pour obtenir un paragraphe de synthèse de ce qui a été mergé.',
  },
};

const COLUMNS = [
  { id: 'ready', cls: 'ok', accent: 'green' },
  { id: 'fix', cls: 'ko', accent: 'red' },
  { id: 'waiting', cls: 'warn', accent: 'amber' },
  { id: 'draft', cls: 'neutral', accent: 'gray' },
];

const EVENT_CLASS = {
  ready: 'ok',
  approved: 'ok',
  merged: 'ok',
  fix: 'ko',
  closed: 'ko',
  comment: 'warn',
  rereview: 'warn',
  review: 'info',
};

const FRESH_MS = 15 * 60 * 1000;
const LOW_QUOTA_THRESHOLD = 200;
const LOGIN_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
const THEMES = ['light', 'dark'];
const THEME_STORAGE_KEY = 'prd-theme';
const DIGEST_GROUP_KEY = 'prd-digest-group';
const DIGEST_LOCAL_KEY = 'prd-digest-local';
const DIGEST_DEFAULT_BRANCH_KEY = 'prd-digest-default-branch';
let currentLang = /^fr/i.test(navigator.language || '') ? 'fr' : 'en';
let currentTheme = loadStoredTheme();
let activeView = 'dashboard';
let selectedRepo = null;
let selectedFollowUser = null;
let searchQuery = '';
let lastState = null;
let requestSeq = 0;
let mutatingFollowing = false;
let updatingApp = false;
let digestPeriod = 'last-workday';
let digestGroupBy = loadStoredString(DIGEST_GROUP_KEY, ['repo', 'ticket'], 'repo');
let digestLocalOnly = loadStoredBool(DIGEST_LOCAL_KEY, false);
let digestDefaultBranchOnly = loadStoredBool(DIGEST_DEFAULT_BRANCH_KEY, true);
let digestSelectedRepo = null;
let digestData = null;
let digestLoading = false;
let digestRequestSeq = 0;
let digestSummaryMap = new Map();
let digestSummaryErrors = new Map();
let digestSummaryLoadingKey = null;
let digestSummarySeq = 0;

function loadStoredString(key, allowed, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return allowed.includes(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

function loadStoredBool(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    if (saved === '1') return true;
    if (saved === '0') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures
  }
}

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function loadStoredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return THEMES.includes(saved) ? saved : systemTheme();
  } catch {
    return systemTheme();
  }
}

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures (e.g. restricted browsing mode)
  }
}

const ui = (lang) => UI[lang] || UI.en;

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

// Allow only http(s) URLs (CI logs may live outside GitHub).
const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
function ticketUrl(key, template) {
  if (!key || typeof template !== 'string' || !template.includes('{key}')) return null;
  return safeUrl(template.replace(/\{key\}/g, encodeURIComponent(key)));
}
function setSearchQuery(q) {
  searchQuery = String(q || '');
  const input = document.getElementById('search-input');
  if (input && input.value !== searchQuery) input.value = searchQuery;
  updateSearchControls();
  if (lastState) render(lastState);
}
function updateSearchControls() {
  const hasQuery = Boolean(searchQuery.trim());
  const clearBtn = document.getElementById('search-clear');
  const kbd = document.getElementById('search-kbd');
  if (clearBtn) clearBtn.hidden = !hasQuery;
  if (kbd) kbd.hidden = hasQuery;
}
function matchesSearch(item, tokens) {
  if (!tokens.length) return true;
  const hay = [
    item.title,
    item.number != null ? `#${item.number}` : '',
    item.repo,
    item.branch,
    item.ticket,
    item.author ? `@${item.author}` : '',
    item.message,
    ...(item.reviewers || []).map((r) => `@${r}`),
  ].filter(Boolean).join(' ').toLowerCase();
  return tokens.every((tok) => hay.includes(tok));
}
function ticketBadges(p, t, ticketCtx) {
  if (!p.ticket) return [];
  const key = p.ticket;
  const count = ticketCtx?.counts?.get(key) || 1;
  const url = ticketUrl(key, ticketCtx?.template);
  const activeFilter = searchQuery.trim().toLowerCase() === key.toLowerCase();
  const toggleTicketFilter = () => setSearchQuery(activeFilter ? '' : key);

  if (url) {
    const out = [
      h('a', {
        class: 'ticket-pill',
        href: url,
        target: '_blank',
        rel: 'noopener noreferrer',
        title: t.ticketOpenTitle(key),
      }, `${key} ↗`),
    ];
    if (count > 1) {
      const filterBtn = h('button', {
        type: 'button',
        class: `ticket-filter-btn${activeFilter ? ' active' : ''}`,
        title: t.ticketFilterTitle(key),
        'aria-pressed': String(activeFilter),
      }, `${count} PR`);
      filterBtn.addEventListener('click', toggleTicketFilter);
      out.push(filterBtn);
    }
    return out;
  }

  const btn = h('button', {
    type: 'button',
    class: 'ticket-pill',
    title: t.ticketFilterTitle(key),
    'aria-pressed': String(activeFilter),
  }, count > 1 ? `${key} · ${count}` : key);
  btn.addEventListener('click', toggleTicketFilter);
  return [btn];
}
function digestTicketEl(key, t) {
  const url = ticketUrl(key, lastState?.ticketUrlTemplate);
  if (url) {
    return h('a', {
      class: 'digest-ticket-pill',
      href: url,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: t.ticketOpenTitle(key),
    }, `${key} ↗`);
  }
  return h('span', { class: 'digest-ticket-pill' }, key);
}
const badge = (cls, text, title) => h('span', { class: `badge ${cls}`, title }, text);
const linkBadge = (cls, text, url, title) => (safeUrl(url)
  ? h('a', { class: `badge ${cls}`, href: safeUrl(url), target: '_blank', rel: 'noopener noreferrer', title }, text)
  : badge(cls, text, title));
const link = (cls, url, ...kids) => h('a', { class: cls, href: safeUrl(url), target: '_blank', rel: 'noopener noreferrer' }, ...kids);

function ago(iso, t) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return t.agoNow;
  if (s < 3600) return t.agoMin(Math.floor(s / 60));
  if (s < 86400) return t.agoHour(Math.floor(s / 3600));
  return t.agoDay(Math.floor(s / 86400));
}

const days = (iso) => Math.floor((Date.now() - new Date(iso)) / 86_400_000);
const hhmm = (iso, t) => new Date(iso).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });
const short = (repo) => repo.split('/').pop();
const repoLine = (p) => h('div', { class: 'repo', title: p.repo }, short(p.repo), h('span', { class: 'num' }, ` #${p.number}`));

function formatSlackLink(p) {
  const url = safeUrl(p.url) || '';
  const base = `${short(p.repo)}#${p.number} — ${p.title}`;
  return url ? `${base} (${url})` : base;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to execCommand when Clipboard API is unavailable or blocked
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.className = 'sr-only';
  ta.setAttribute('readonly', '');
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('Copy failed');
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(shapes) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of shapes) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

const copyIcon = () => svgIcon([
  ['rect', { x: '5.5', y: '5.5', width: '8', height: '8', rx: '1.5' }],
  ['path', { d: 'M10.5 5.5V3.75A1.25 1.25 0 0 0 9.25 2.5h-5.5A1.25 1.25 0 0 0 2.5 3.75v5.5a1.25 1.25 0 0 0 1.25 1.25H5.5' }],
]);

const checkIcon = () => svgIcon([
  ['path', { d: 'M3.2 8.5 6.5 11.8 12.8 4.6' }],
]);

const ideIcon = () => svgIcon([
  ['path', { d: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3.5 7 12.5' }],
]);

const sparkleIcon = () => svgIcon([
  ['path', { d: 'M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6Z' }],
]);

const rerunIcon = () => svgIcon([
  ['path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.4-3.6' }],
  ['path', { d: 'M13.2 2.4v2.8h-2.8' }],
]);

const updateBranchIcon = () => svgIcon([
  ['circle', { cx: '4.5', cy: '4', r: '1.5' }],
  ['circle', { cx: '4.5', cy: '12', r: '1.5' }],
  ['circle', { cx: '11.5', cy: '10', r: '1.5' }],
  ['path', { d: 'M4.5 5.5v5M11.5 8.5V6.5a2 2 0 0 0-2-2H6' }],
]);

const draftIcon = () => svgIcon([
  ['path', { d: 'M11.2 2.6 13.4 4.8 6.2 12H4V9.8Z' }],
]);

const updateIcon = () => svgIcon([
  ['path', { d: 'M8 12.5V3.5M4.5 7 8 3.5 11.5 7' }],
]);

const settingsIcon = () => svgIcon([
  ['path', { d: 'M2.5 4.2h11M2.5 8h11M2.5 11.8h11' }],
  ['circle', { cx: '5.5', cy: '4.2', r: '1.3', fill: 'currentColor' }],
  ['circle', { cx: '10.5', cy: '8', r: '1.3', fill: 'currentColor' }],
  ['circle', { cx: '6.5', cy: '11.8', r: '1.3', fill: 'currentColor' }],
]);

const themeIcons = {
  light: () => svgIcon([
    ['circle', { cx: '8', cy: '8', r: '3' }],
    ['path', { d: 'M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1' }],
  ]),
  dark: () => svgIcon([
    ['path', { d: 'M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4a5.5 5.5 0 1 0 6.4 6.4Z' }],
  ]),
};

function applyTheme(theme) {
  currentTheme = THEMES.includes(theme) ? theme : systemTheme();
  document.documentElement.dataset.theme = currentTheme;

  const btn = document.getElementById('theme-toggle');
  if (btn) {
    const label = ui(currentLang).themeLabel[currentTheme];
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.replaceChildren(themeIcons[currentTheme]());
  }
}

function slackCopyButton(p, t) {
  const btn = h('button', {
    type: 'button',
    class: 'copy-btn',
    title: t.copyLinkTitle,
    'aria-label': t.copyLinkTitle,
  }, copyIcon());
  let resetTimer = null;
  btn.addEventListener('click', async () => {
    try {
      await copyText(formatSlackLink(p));
      btn.replaceChildren(checkIcon());
      btn.title = t.copied;
      btn.setAttribute('aria-label', t.copied);
      btn.classList.add('copied');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        btn.replaceChildren(copyIcon());
        btn.title = t.copyLinkTitle;
        btn.setAttribute('aria-label', t.copyLinkTitle);
        btn.classList.remove('copied');
      }, 1500);
    } catch {
      // Ignore clipboard failures (e.g. unfocused tab)
    }
  });
  return btn;
}

function avatarEl(author, avatarUrl) {
  const src = safeUrl(avatarUrl);
  if (src) return h('img', { src, alt: '' });
  const initial = (author || '?').replace(/[^a-z0-9]/gi, '').charAt(0) || '?';
  return h('span', { class: 'avatar-fallback', 'aria-hidden': 'true' }, initial);
}

// CI status: when failing, show one clickable badge per failing job linking to its log.
function ciBadges(p, t) {
  if (p.ci === 'SUCCESS') return [badge('ok', t.ciOk)];
  if (p.ci === 'PENDING' || p.ci === 'EXPECTED') return [badge('warn', t.ciPending)];
  if (p.ci !== 'FAILURE' && p.ci !== 'ERROR') return [];
  const checks = p.failedChecks || [];
  if (!checks.length) return [badge('ko', t.ciFail)];
  const shown = checks.slice(0, 3).map((c) => linkBadge('ko', `✗ ${c.name}`, c.url, t.openLog(c.name)));
  if (checks.length > 3) {
    shown.push(badge('ko', `+${checks.length - 3}`, checks.slice(3).map((c) => c.name).join('\n')));
  }
  return shown;
}

function reviewBadges(p, t) {
  const approvedBy = Array.isArray(p.approvedBy) ? p.approvedBy : [];
  const approversTitle = approvedBy.length ? t.approvedByTitle(approvedBy) : null;
  if (p.reviewDecision === 'APPROVED') {
    return [badge('ok', t.approvedCount(approvedBy.length), approversTitle)];
  }
  const out = [];
  if (approvedBy.length > 0) {
    out.push(badge('ok', t.partialApprovals(approvedBy.length), approversTitle));
  }
  if (p.reviewDecision === 'CHANGES_REQUESTED') out.push(badge('ko', t.changesRequested));
  else if (p.reviewDecision === 'REVIEW_REQUIRED') out.push(badge('neutral', t.reviewRequired));
  return out;
}

const card = (p, fresh, accent, ...kids) =>
  h('div', { class: `card accent-${accent}${fresh.has(p.url) ? ' fresh' : ''}` }, ...kids);

function actionButton({ action, prUrl, iconFn, label, title }, t) {
  const btn = h(
    'button',
    {
      type: 'button',
      class: `action-btn${label ? ' labeled' : ''}`,
      title,
      'aria-label': title,
    },
    iconFn(),
    label || null,
  );
  let resetTimer = null;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, prUrl }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

      btn.replaceChildren(...[checkIcon(), label].filter(Boolean));
      btn.title = action.startsWith('gh-') ? t.actionDone : t.actionLaunched;
      btn.classList.add('done');
      if (action.startsWith('gh-')) {
        setTimeout(() => load('GET'), 2500);
      }
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        btn.replaceChildren(...[iconFn(), label].filter(Boolean));
        btn.title = title;
        btn.classList.remove('done');
      }, 1500);
    } catch (e) {
      const err = document.getElementById('error');
      err.hidden = false;
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });
  return btn;
}

const GHA_RUN_URL_RE = /\/actions\/runs\/\d+(?:\/|$|\?)/;
const hasRerunableCheck = (p) => (p.failedChecks || []).some((c) => typeof c?.url === 'string' && GHA_RUN_URL_RE.test(c.url));

function cardHeader(p, t, caps, { allowCopy = false, claudeAction = null, allowGhActions = false } = {}) {
  const buttons = [];
  const hasLocal = caps.localRepos.has(p.repo);
  if (allowGhActions && caps.ghActions) {
    if ((p.ci === 'FAILURE' || p.ci === 'ERROR') && hasRerunableCheck(p)) {
      buttons.push(actionButton({
        action: 'gh-rerun-ci',
        prUrl: p.url,
        iconFn: rerunIcon,
        label: null,
        title: t.ghRerunTitle,
      }, t));
    }
    if (p.mergeState === 'BEHIND' && p.mergeable !== 'CONFLICTING') {
      buttons.push(actionButton({
        action: 'gh-update-branch',
        prUrl: p.url,
        iconFn: updateBranchIcon,
        label: null,
        title: t.ghUpdateBranchTitle,
      }, t));
    }
    if (p.isDraft) {
      buttons.push(actionButton({
        action: 'gh-ready',
        prUrl: p.url,
        iconFn: checkIcon,
        label: t.ghReady,
        title: t.ghReadyTitle,
      }, t));
    } else if (p.category !== 'ready') {
      buttons.push(actionButton({
        action: 'gh-draft',
        prUrl: p.url,
        iconFn: draftIcon,
        label: null,
        title: t.ghDraftTitle,
      }, t));
    }
  }
  if (caps.ide && hasLocal) {
    buttons.push(actionButton({
      action: 'open-ide',
      prUrl: p.url,
      iconFn: ideIcon,
      label: null,
      title: t.openInIde(caps.ideLabel || caps.ide),
    }, t));
  }
  const aiLabel = t.digestAiProviderLabel[caps.actionAi] || 'Claude Code';
  if (caps.claude && claudeAction === 'claude-review') {
    buttons.push(actionButton({
      action: 'claude-review',
      prUrl: p.url,
      iconFn: sparkleIcon,
      label: t.claudeReview,
      title: t.claudeReviewTitle(aiLabel),
    }, t));
  } else if (caps.claude && claudeAction === 'claude-fix' && hasLocal) {
    buttons.push(actionButton({
      action: 'claude-fix',
      prUrl: p.url,
      iconFn: sparkleIcon,
      label: t.claudeFix,
      title: t.claudeFixTitle(aiLabel),
    }, t));
  }
  if (allowCopy) buttons.push(slackCopyButton(p, t));
  if (!buttons.length) return repoLine(p);
  return h('div', { class: 'repo-row' }, repoLine(p), h('div', { class: 'card-actions' }, ...buttons));
}

function myCard(p, fresh, accent, staleDays, t, caps, ticketCtx) {
  const idle = days(p.updatedAt);
  const header = cardHeader(p, t, caps, {
    allowCopy: p.category === 'waiting',
    claudeAction: p.category === 'fix' ? 'claude-fix' : null,
    allowGhActions: true,
  });
  return card(p, fresh, accent,
    h('div', { class: 'body' },
      header,
      link('title', p.url, p.title),
      h('div', { class: 'sub' }, t.updated(ago(p.updatedAt, t))),
      h('div', { class: 'badges' },
        ticketBadges(p, t, ticketCtx),
        ciBadges(p, t),
        reviewBadges(p, t),
        p.mergeable === 'CONFLICTING' && badge('ko', t.conflicts),
        p.mergeState === 'BEHIND' && badge('warn', t.behind),
        p.unresolved > 0 && badge('warn', t.unresolved(p.unresolved)),
        p.category === 'waiting' && idle >= staleDays && badge('ko', t.idle(idle)),
        p.reviewers.length > 0 && badge('neutral', t.waitingOn(p.reviewers.join(', '))),
      ),
    ),
  );
}

function reviewCard(p, fresh, staleDays, t, caps, ticketCtx) {
  const since = p.requestedAt || p.createdAt;
  const waited = days(since);
  return card(p, fresh, p.isBot ? 'gray' : 'blue',
    avatarEl(p.author, p.authorAvatar),
    h('div', { class: 'body' },
      cardHeader(p, t, caps, { claudeAction: p.isBot ? null : 'claude-review' }),
      link('title', p.url, p.title),
      h('div', { class: 'sub' }, t.requestedBy(p.author, ago(since, t))),
      h('div', { class: 'badges' },
        ticketBadges(p, t, ticketCtx),
        !p.isBot && waited >= staleDays && badge('ko', t.waitingSince(waited)),
        p.isDraft && badge('neutral', t.draft),
        ciBadges(p, t),
        badge('neutral', `+${p.additions} −${p.deletions}`),
      ),
    ),
  );
}

function reReviewCard(p, fresh, t, caps, ticketCtx) {
  const [cls, label] = t.myReview[p.myReview?.state] || t.myReview.fallback;
  return card(p, fresh, 'amber',
    avatarEl(p.author, p.authorAvatar),
    h('div', { class: 'body' },
      cardHeader(p, t, caps, { claudeAction: p.isBot ? null : 'claude-review' }),
      link('title', p.url, p.title),
      h('div', { class: 'sub' }, t.newCommits(p.author, ago(p.headAt || p.updatedAt, t))),
      h('div', { class: 'badges' },
        ticketBadges(p, t, ticketCtx),
        badge(cls, label),
        p.isDraft && badge('neutral', t.draft),
        ciBadges(p, t),
      ),
    ),
  );
}

function followingCategory(p) {
  if (p.category) return p.category;
  if (p.isDraft) return 'draft';
  if (p.ci === 'FAILURE' || p.ci === 'ERROR' || p.mergeable === 'CONFLICTING'
    || p.reviewDecision === 'CHANGES_REQUESTED' || p.mergeState === 'BEHIND') return 'fix';
  if (p.mergeState === 'CLEAN' || p.mergeState === 'HAS_HOOKS') return 'ready';
  return 'waiting';
}

function followingCard(p, fresh, accent, staleDays, t, caps, ticketCtx) {
  const idle = days(p.updatedAt);
  const category = followingCategory(p);
  return card(p, fresh, accent,
    avatarEl(p.author, p.authorAvatar),
    h('div', { class: 'body' },
      cardHeader(p, t, caps),
      link('title', p.url, p.title),
      h('div', { class: 'sub' }, t.followingBy(p.author, ago(p.updatedAt, t))),
      h('div', { class: 'badges' },
        ticketBadges(p, t, ticketCtx),
        ciBadges(p, t),
        reviewBadges(p, t),
        p.mergeable === 'CONFLICTING' && badge('ko', t.conflicts),
        p.mergeState === 'BEHIND' && badge('warn', t.behind),
        p.unresolved > 0 && badge('warn', t.unresolved(p.unresolved)),
        category === 'waiting' && idle >= staleDays && badge('ko', t.idle(idle)),
        p.reviewers?.length > 0 && badge('neutral', t.waitingOn(p.reviewers.join(', '))),
        badge('neutral', `+${p.additions} −${p.deletions}`),
      ),
    ),
  );
}

function renderUpdateButton(update, t) {
  const btn = document.getElementById('update-btn');
  if (!btn || updatingApp) return;
  if (!update || !update.available || !update.behind) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  btn.disabled = Boolean(update.dirty);
  btn.classList.toggle('dirty', Boolean(update.dirty));
  btn.replaceChildren(updateIcon(), t.updateLabel(update.behind));
  btn.title = update.dirty
    ? t.updateDirtyTitle(update.behind)
    : t.updateTooltip(update.behind, update.commits);
}

function pickFavicon({ error, mine, review, reReview }) {
  if (error || mine.some((p) => p.category === 'fix')) return '/favicon-alert.svg';
  if (review.some((p) => !p.isBot) || reReview.some((p) => !p.isBot)) return '/favicon-review.svg';
  if (mine.some((p) => p.category === 'ready')) return '/favicon-ready.svg';
  return '/favicon.svg';
}

function updateFavicon(href) {
  const el = document.getElementById('favicon');
  if (el && el.getAttribute('href') !== href) el.setAttribute('href', href);
}

function collectRepos(s) {
  const seenUrls = new Set();
  const counts = new Map();
  let totalUniquePrs = 0;
  for (const list of [s.mine, s.review, s.reReview || [], s.followingPrs || []]) {
    for (const p of list) {
      if (!p.repo) continue;
      if (p.url && seenUrls.has(p.url)) continue;
      if (p.url) seenUrls.add(p.url);
      totalUniquePrs += 1;
      counts.set(p.repo, (counts.get(p.repo) || 0) + 1);
    }
  }
  for (const e of s.events || []) {
    if (e.repo && !counts.has(e.repo)) counts.set(e.repo, 0);
  }
  const repos = [...counts.entries()].sort((a, b) => short(a[0]).localeCompare(short(b[0])) || a[0].localeCompare(b[0]));
  return { repos, totalUniquePrs };
}

function renderRepoFilter(s, t) {
  const nav = document.getElementById('repo-filter');
  nav.setAttribute('aria-label', t.filterLabel);
  const { repos, totalUniquePrs } = collectRepos(s);
  if (selectedRepo && !repos.some(([r]) => r === selectedRepo)) selectedRepo = null;
  if (repos.length < 2) {
    nav.hidden = true;
    nav.replaceChildren();
    return;
  }

  const shortCounts = new Map();
  for (const [r] of repos) {
    const name = short(r);
    shortCounts.set(name, (shortCounts.get(name) || 0) + 1);
  }

  const makeChip = (repo, label, count) => {
    const active = selectedRepo === repo;
    const btn = h(
      'button',
      {
        type: 'button',
        class: `chip${active ? ' active' : ''}`,
        'aria-pressed': String(active),
        title: repo || t.allRepos,
      },
      label,
      count > 0 && h('span', { class: 'count' }, count),
    );
    btn.addEventListener('click', () => {
      selectedRepo = active && repo !== null ? null : repo;
      if (lastState) render(lastState);
    });
    return btn;
  };

  nav.hidden = false;
  nav.replaceChildren(
    makeChip(null, t.allRepos, totalUniquePrs),
    ...repos.map(([r, count]) => makeChip(r, shortCounts.get(short(r)) > 1 ? r : short(r), count)),
  );
}

function showFollowingError(msg) {
  const el = document.getElementById('following-error');
  el.hidden = !msg;
  el.textContent = msg || '';
}

async function mutateFollowing(action, login) {
  showFollowingError('');
  const addBtn = document.getElementById('following-add');
  const input = document.getElementById('following-input');
  const t = ui(currentLang);
  const seq = ++requestSeq;
  mutatingFollowing = true;
  addBtn.disabled = true;
  input.disabled = true;
  if (action === 'add') addBtn.textContent = t.followingAdding;
  try {
    const res = await fetch('/api/following', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, login }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }
    if (action === 'add') input.value = '';
    if (seq === requestSeq) render(payload);
  } catch (e) {
    showFollowingError(e.message);
  } finally {
    mutatingFollowing = false;
    addBtn.disabled = false;
    input.disabled = false;
    addBtn.textContent = ui(currentLang).followingAdd;
  }
}

const byDate = (key, dir = 1) => (a, b) => dir * (new Date(a[key]) - new Date(b[key]));
const emptyMsg = (text) => [h('div', { class: 'empty' }, text)];

function render(s) {
  lastState = s;
  const lang = s.lang || currentLang;
  currentLang = lang;
  const t = ui(lang);
  document.documentElement.lang = lang;

  const refreshBtn = document.getElementById('refresh');
  refreshBtn.textContent = t.refresh;
  refreshBtn.title = t.refreshTitle;
  applyTheme(currentTheme);
  applySettingsI18n(t);
  applyViewTabsI18n(t);
  renderDigestTabBadge(s.digestSummary);
  if (activeView === 'digest') renderDigest();
  document.getElementById('activity-title').textContent = t.activityTitle;

  const followInput = document.getElementById('following-input');
  followInput.placeholder = t.followingPlaceholder;
  followInput.setAttribute('aria-label', t.followingInputLabel);
  if (!mutatingFollowing) document.getElementById('following-add').textContent = t.followingAdd;

  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.placeholder = t.searchPlaceholder;
    searchInput.setAttribute('aria-label', t.searchLabel);
  }
  const searchClearBtn = document.getElementById('search-clear');
  if (searchClearBtn) searchClearBtn.setAttribute('aria-label', t.searchClear);
  updateSearchControls();

  const err = document.getElementById('error');
  err.hidden = !s.error;
  err.textContent = s.error ? t.fetchError(s.error) : '';

  if (s.viewer) {
    const img = document.getElementById('avatar');
    const src = safeUrl(s.viewer.avatarUrl);
    if (src) {
      img.src = src;
      img.hidden = false;
    } else {
      img.hidden = true;
    }
    img.title = s.viewer.login;
  }

  const updatedEl = document.getElementById('updated');
  const rem = s.rateLimit?.remaining;
  const cost = s.rateLimit?.cost;
  const lowQuota = typeof rem === 'number' && rem < LOW_QUOTA_THRESHOLD;
  const baseUpdated = s.updatedAt ? t.updatedAt(hhmm(s.updatedAt, t), s.pollSeconds) : t.loading;
  updatedEl.textContent = lowQuota ? `${baseUpdated}${t.quotaLow(rem.toLocaleString(t.locale))}` : baseUpdated;
  updatedEl.classList.toggle('warn', lowQuota);
  updatedEl.title = typeof rem === 'number'
    ? t.quotaTooltip(rem.toLocaleString(t.locale), cost ?? 0)
    : '';
  renderUpdateButton(s.update, t);

  // Global tab title and favicon always reflect all repos (independent of quick filter).
  const allReview = s.review || [];
  const allReReview = s.reReview || [];
  const allMine = s.mine || [];
  const pending = allReview.filter((p) => !p.isBot).length
    + allReReview.filter((p) => !p.isBot).length
    + allMine.filter((p) => p.category === 'fix').length;
  document.title = pending ? `(${pending}) PR Dashboard` : 'PR Dashboard';
  updateFavicon(pickFavicon({ error: s.error, mine: allMine, review: allReview, reReview: allReReview }));

  renderRepoFilter(s, t);

  const searchTokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchRepo = (item) => (!selectedRepo || item.repo === selectedRepo) && matchesSearch(item, searchTokens);
  const filteredEvents = (s.events || []).filter(matchRepo);
  const fresh = new Set((s.events || []).filter((e) => Date.now() - new Date(e.at) < FRESH_MS).map((e) => e.url));
  const staleDays = s.staleDays ?? 3;
  const caps = {
    ide: s.capabilities?.ide || null,
    ideLabel: s.capabilities?.ideLabel || null,
    actionAi: s.capabilities?.actionAi || (s.capabilities?.claude ? 'claude' : 'off'),
    claude: Boolean(s.capabilities?.claude || (s.capabilities?.actionAi && s.capabilities.actionAi !== 'off')),
    ghActions: Boolean(s.capabilities?.ghActions),
    localRepos: new Set(s.capabilities?.localRepos || []),
  };

  // Count unique PRs per ticket across all open lists to highlight multi-repo tickets
  const ticketCounts = new Map();
  const seenTicketUrls = new Set();
  for (const list of [allMine, allReview, allReReview, s.followingPrs || []]) {
    for (const p of list) {
      if (!p.ticket || (p.url && seenTicketUrls.has(p.url))) continue;
      if (p.url) seenTicketUrls.add(p.url);
      ticketCounts.set(p.ticket, (ticketCounts.get(p.ticket) || 0) + 1);
    }
  }
  const ticketCtx = { template: s.ticketUrlTemplate || '', counts: ticketCounts };

  // Review requests: humans first (oldest waiting first), bots folded separately
  const review = allReview.filter(matchRepo).sort((a, b) => new Date(a.requestedAt || a.createdAt) - new Date(b.requestedAt || b.createdAt));
  const humans = review.filter((p) => !p.isBot);
  const bots = review.filter((p) => p.isBot);
  document.getElementById('review-title').textContent = t.reviewTitle(humans.length);
  document.getElementById('review').replaceChildren(
    ...(humans.length ? humans.map((p) => reviewCard(p, fresh, staleDays, t, caps, ticketCtx)) : emptyMsg(t.reviewEmpty)),
  );
  document.getElementById('bots-wrap').hidden = !bots.length;
  document.getElementById('bots-title').textContent = t.botsTitle(bots.length);
  document.getElementById('bots').replaceChildren(...bots.map((p) => reviewCard(p, fresh, staleDays, t, caps, ticketCtx)));

  // Re-reviews: PRs where you requested changes first, then newest commits
  const rank = (p) => (p.myReview?.state === 'CHANGES_REQUESTED' ? 0 : 1);
  const reReview = allReReview.filter(matchRepo).sort((a, b) => rank(a) - rank(b) || byDate('headAt', -1)(a, b));
  document.getElementById('rereview-title').textContent = t.rereviewTitle(reReview.length);
  document.getElementById('rereview').replaceChildren(
    ...(reReview.length ? reReview.map((p) => reReviewCard(p, fresh, t, caps, ticketCtx)) : emptyMsg(t.rereviewEmpty)),
  );

  // My PRs: four columns, most recently updated first
  const mine = allMine.filter(matchRepo).sort(byDate('updatedAt', -1));
  document.getElementById('mine-title').textContent = t.mineTitle(mine.length);
  document.getElementById('mine').replaceChildren(...COLUMNS.map((c) => {
    const items = mine.filter((p) => p.category === c.id);
    return h('div', { class: 'col' },
      h('h3', null, h('span', { class: `dot ${c.cls}` }), t.columns[c.id], h('span', { class: 'count' }, items.length)),
      items.length ? items.map((p) => myCard(p, fresh, c.accent, staleDays, t, caps, ticketCtx)) : h('div', { class: 'empty' }, '—'),
    );
  }));

  // Following: collapsed by default, includes duplicates of PRs already shown above
  const followedUsers = s.following || [];
  if (selectedFollowUser && !followedUsers.includes(selectedFollowUser)) selectedFollowUser = null;
  const repoFollowingPrs = (s.followingPrs || []).filter(matchRepo).sort(byDate('updatedAt', -1));
  const countByUser = new Map();
  for (const p of repoFollowingPrs) {
    const key = String(p.author || '').toLowerCase();
    countByUser.set(key, (countByUser.get(key) || 0) + 1);
  }
  const visibleFollowingPrs = selectedFollowUser
    ? repoFollowingPrs.filter((p) => String(p.author || '').toLowerCase() === selectedFollowUser)
    : repoFollowingPrs;

  const loadedFollowing = (s.followingPrs || []).length;
  const followingHidden = Math.max(0, (s.followingTotal ?? loadedFollowing) - loadedFollowing);
  document.getElementById('following-title').textContent = t.followingTitle(repoFollowingPrs.length, followedUsers.length, followingHidden);
  document.getElementById('following-tags').replaceChildren(...followedUsers.map((u) => {
    const active = selectedFollowUser === u;
    const count = countByUser.get(u) || 0;
    const filterBtn = h(
      'button',
      {
        type: 'button',
        class: 'user-tag-filter',
        title: t.followingFilter(u),
        'aria-pressed': String(active),
      },
      `@${u}`,
      count > 0 && h('span', { class: 'count' }, count),
    );
    filterBtn.addEventListener('click', () => {
      selectedFollowUser = active ? null : u;
      if (lastState) render(lastState);
    });

    const removeBtn = h('button', {
      type: 'button',
      class: 'user-tag-remove',
      title: t.followingRemove(u),
      'aria-label': t.followingRemove(u),
    }, '×');
    removeBtn.addEventListener('click', () => mutateFollowing('remove', u));

    return h('span', { class: `user-tag${active ? ' active' : ''}` }, filterBtn, removeBtn);
  }));

  const followingEmpty = !followedUsers.length
    ? t.followingEmptyUsers
    : (selectedFollowUser ? t.followingEmptyUser(selectedFollowUser) : t.followingEmptyPrs);
  const followingEl = document.getElementById('following');
  if (!followedUsers.length || !visibleFollowingPrs.length) {
    followingEl.replaceChildren(h('div', { class: 'empty following-empty' }, followingEmpty));
  } else {
    followingEl.replaceChildren(...COLUMNS.map((c) => {
      const items = visibleFollowingPrs.filter((p) => followingCategory(p) === c.id);
      return h('div', { class: 'col' },
        h('h3', null, h('span', { class: `dot ${c.cls}` }), t.columns[c.id], h('span', { class: 'count' }, items.length)),
        items.length ? items.map((p) => followingCard(p, fresh, c.accent, staleDays, t, caps, ticketCtx)) : h('div', { class: 'empty' }, '—'),
      );
    }));
  }

  document.getElementById('activity').replaceChildren(
    ...(filteredEvents.length
      ? filteredEvents.map((e) => h('li', null,
          h('time', { datetime: e.at }, hhmm(e.at, t)),
          h('span', { class: `dot ${EVENT_CLASS[e.kind] || 'neutral'}` }),
          h('span', null, h('strong', null, e.message), ' — ',
            link(null, e.url, h('strong', null, short(e.repo)), h('span', { class: 'num' }, ` #${e.number}`), ` ${e.title}`))))
      : [h('li', { class: 'empty' }, t.activityEmpty)]),
  );
}

async function submitFollow() {
  const input = document.getElementById('following-input');
  const cleaned = input.value.trim().replace(/^@+/, '');
  if (!LOGIN_RE.test(cleaned)) {
    showFollowingError(ui(currentLang).followingInvalid);
    input.focus();
    return;
  }
  await mutateFollowing('add', cleaned);
}

async function load(method = 'GET') {
  if (updatingApp) return;
  if (method === 'GET' && mutatingFollowing) return;
  const seq = ++requestSeq;
  const url = method === 'POST' ? '/api/refresh' : '/api/state';
  try {
    const res = await fetch(url, { method });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (seq === requestSeq && !updatingApp) render(data);
  } catch (e) {
    if (seq !== requestSeq || updatingApp) return;
    const t = ui(currentLang);
    const err = document.getElementById('error');
    err.hidden = false;
    err.textContent = t.unreachable(e.message);
    updateFavicon('/favicon-alert.svg');
  }
}

async function waitForRestartAndReload(previousPid) {
  const deadline = Date.now() + 20_000;
  let sawDown = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (sawDown || (previousPid && data.pid && data.pid !== previousPid)) {
          window.location.reload();
          return;
        }
      }
    } catch {
      sawDown = true;
    }
  }
  window.location.reload();
}

async function triggerUpdate() {
  const headerBtn = document.getElementById('update-btn');
  const modalBtn = document.getElementById('settings-update-apply');
  const checkBtn = document.getElementById('settings-update-check');
  if (updatingApp) return;
  if (lastState?.update?.dirty) return;
  const t = ui(currentLang);
  updatingApp = true;
  if (headerBtn) {
    headerBtn.disabled = true;
    headerBtn.replaceChildren(updateIcon(), t.updating);
  }
  if (modalBtn) {
    modalBtn.disabled = true;
    modalBtn.replaceChildren(updateIcon(), t.updating);
  }
  if (checkBtn) checkBtn.disabled = true;
  try {
    const res = await fetch('/api/update', { method: 'POST' });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
    if (headerBtn) headerBtn.replaceChildren(updateIcon(), t.restarting);
    if (modalBtn) modalBtn.replaceChildren(updateIcon(), t.restarting);
    await waitForRestartAndReload(payload.previousPid);
  } catch (e) {
    updatingApp = false;
    if (headerBtn) headerBtn.disabled = false;
    if (modalBtn) modalBtn.disabled = false;
    if (checkBtn) checkBtn.disabled = false;
    const dialog = document.getElementById('settings-dialog');
    const targetErr = dialog?.open
      ? document.getElementById('settings-error')
      : document.getElementById('error');
    if (targetErr) {
      targetErr.hidden = false;
      targetErr.textContent = e.message;
    }
    if (lastState) {
      renderUpdateButton(lastState.update, ui(currentLang));
      renderSettingsUpdate(lastState.update, settingsAppVersion, settingsIsDemo, ui(currentLang));
    }
  }
}

function formatIsoDay(isoDay, t) {
  if (!isoDay) return '';
  const [y, m, d] = isoDay.split('-').map(Number);
  if (!y || !m || !d) return isoDay;
  return new Date(y, m - 1, d).toLocaleDateString(t.locale, { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatDateRange(from, to, t) {
  if (!from) return '';
  if (!to || from === to) return formatIsoDay(from, t);
  return `${formatIsoDay(from, t)} → ${formatIsoDay(to, t)}`;
}

function formatMergedWhen(iso, multiDay, t) {
  if (!iso) return '';
  const d = new Date(iso);
  if (!multiDay) return d.toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleString(t.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function applyViewTabsI18n(t) {
  const dashBtn = document.getElementById('tab-dashboard');
  if (dashBtn) dashBtn.textContent = t.tabDashboard;
  const digLbl = document.getElementById('tab-digest-label');
  if (digLbl) digLbl.textContent = t.tabDigest;
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('digest-period-workday', t.digestPeriodWorkday);
  setText('digest-period-today', t.digestPeriodToday);
  setText('digest-period-7d', t.digestPeriod7d);
  setText('digest-group-repo', t.digestGroupRepo);
  setText('digest-group-ticket', t.digestGroupTicket);
}

function renderDigestTabBadge(summary) {
  const badgeEl = document.getElementById('tab-digest-badge');
  if (!badgeEl) return;
  if (!summary?.configured || typeof summary.humanCount !== 'number') {
    badgeEl.hidden = true;
    badgeEl.textContent = '';
    return;
  }
  badgeEl.hidden = false;
  badgeEl.textContent = String(summary.humanCount);
}

function groupDigestPrs(prs, groupBy, t) {
  const map = new Map();
  for (const p of prs) {
    const key = groupBy === 'ticket' ? (p.ticket || '__none__') : p.repo;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(p);
  }
  const entries = [...map.entries()].map(([key, items]) => {
    const repos = new Set(items.map((p) => p.repo));
    const additions = items.reduce((acc, p) => acc + (p.additions || 0), 0);
    const deletions = items.reduce((acc, p) => acc + (p.deletions || 0), 0);
    const label = groupBy === 'ticket'
      ? (key === '__none__' ? t.digestNoTicket : key)
      : short(key);
    const titleAttr = groupBy === 'ticket' ? label : key;
    return {
      key,
      label,
      titleAttr,
      isTicketless: groupBy === 'ticket' && key === '__none__',
      items,
      repoCount: repos.size,
      additions,
      deletions,
    };
  });

  if (groupBy === 'ticket') {
    entries.sort((a, b) => {
      if (a.isTicketless !== b.isTicketless) return a.isTicketless ? 1 : -1;
      return b.items.length - a.items.length || a.label.localeCompare(b.label);
    });
  } else {
    entries.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  }
  return entries;
}

function digestSummaryScopeKey(data, applyLocal, defaultBranchOnly = digestDefaultBranchOnly) {
  if (!data) return '';
  return `${data.aiProvider || 'off'}|${currentLang}|${data.filter}|${data.period}|${data.from}|${data.to}|${applyLocal ? '1' : '0'}|${defaultBranchOnly ? '1' : '0'}`;
}

function buildPrRefIndex(prs) {
  const index = new Map();
  for (const p of prs || []) {
    if (!p?.url || !p?.repo || !p?.number) continue;
    const url = safeUrl(p.url);
    if (!url) continue;
    const fullKey = `${p.repo.toLowerCase()}#${p.number}`;
    const shortKey = `${short(p.repo).toLowerCase()}#${p.number}`;
    index.set(fullKey, { label: `${short(p.repo)}#${p.number}`, url });
    if (!index.has(shortKey)) index.set(shortKey, { label: `${short(p.repo)}#${p.number}`, url });
  }
  return index;
}

function formatDigestMarkdown(data, { humans, bots, groupBy, summary = null }, t) {
  const range = formatDateRange(data.from, data.to, t);
  const lines = [t.digestMdHeading(range), ''];
  if (summary?.paragraph) {
    if (summary.headline) lines.push(`> **${summary.headline}**`, '>');
    lines.push(`> ${summary.paragraph}`, '');
    if (summary.highlights?.length) {
      for (const hl of summary.highlights) {
        const refs = hl.refs?.length ? ` (${hl.refs.join(', ')})` : '';
        lines.push(`- **${hl.topic}** : ${hl.detail}${refs}`);
      }
      lines.push('');
    }
  }
  const groups = groupDigestPrs(humans, groupBy, t);
  for (const g of groups) {
    const suffix = groupBy === 'ticket' && g.repoCount > 1
      ? ` (${t.digestPrCount(g.items.length)} · ${t.digestRepoCount(g.repoCount)})`
      : ` (${t.digestPrCount(g.items.length)})`;
    lines.push(`## ${g.label}${suffix}`);
    for (const p of g.items) {
      const ref = `${short(p.repo)}#${p.number}`;
      const safe = safeUrl(p.url);
      const refLink = safe ? `[${ref}](${safe})` : ref;
      const ticketTag = (groupBy === 'repo' && p.ticket) ? `\`${p.ticket}\` ` : '';
      const diffStr = `+${p.additions ?? 0}/-${p.deletions ?? 0}`;
      lines.push(`- ${ticketTag}${refLink} — ${p.title} (@${p.author}, ${diffStr})`);
    }
    lines.push('');
  }
  if (bots.length) {
    lines.push(t.digestMdBotsLine(bots.length));
  }
  return `${lines.join('\n').trim()}\n`;
}

function digestRow(p, { showRepo, showTicket, multiDay }, t) {
  const metaParts = [
    h('span', null, `@${p.author}`),
    p.mergedBy && p.mergedBy !== p.author ? h('span', null, t.digestMergedBy(p.mergedBy)) : null,
    p.isDefaultBranch === false && p.baseBranch ? badge('warn', `→ ${p.baseBranch}`) : null,
    h('span', { class: 'digest-diff' }, `+${p.additions ?? 0} −${p.deletions ?? 0}`),
    p.mergedAt ? h('span', null, formatMergedWhen(p.mergedAt, multiDay, t)) : null,
    ...(p.labels || []).slice(0, 3).map((lbl) => badge('neutral', lbl)),
  ].filter(Boolean);

  return h('li', { class: 'digest-row' },
    avatarEl(p.author, p.authorAvatar),
    h('div', { class: 'digest-row-body' },
      h('div', { class: 'digest-row-top' },
        showRepo && h('span', { class: 'digest-repo-pill', title: p.repo }, short(p.repo)),
        showTicket && p.ticket && digestTicketEl(p.ticket, t),
        link('digest-pr-link', p.url, p.title),
        h('span', { class: 'digest-pr-num' }, `#${p.number}`),
      ),
      h('div', { class: 'digest-row-sub' }, ...metaParts),
    ),
  );
}

async function loadDigestSummary({ period = digestPeriod, localOnly = false, defaultBranchOnly = digestDefaultBranchOnly, force = false } = {}) {
  if (!digestData || !digestData.configured || digestData.aiProvider === 'off') return;
  const scopeKey = digestSummaryScopeKey(digestData, localOnly, defaultBranchOnly);
  if (digestSummaryLoadingKey === scopeKey && !force) return;
  const seq = ++digestSummarySeq;
  digestSummaryLoadingKey = scopeKey;
  digestSummaryErrors.delete(scopeKey);
  if (activeView === 'digest') renderDigest();

  try {
    const res = await fetch('/api/digest/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period, localOnly, defaultBranchOnly, force }),
    });
    const payload = await res.json().catch(() => ({}));
    if (seq !== digestSummarySeq) return;
    if (!res.ok) {
      digestSummaryErrors.set(scopeKey, payload.error || `HTTP ${res.status}`);
    } else if (payload.error) {
      digestSummaryErrors.set(scopeKey, payload.error);
    } else if (payload.summary) {
      digestSummaryMap.set(scopeKey, payload.summary);
    }
  } catch (e) {
    if (seq !== digestSummarySeq) return;
    digestSummaryErrors.set(scopeKey, e.message);
  } finally {
    if (seq === digestSummarySeq) {
      digestSummaryLoadingKey = null;
      if (activeView === 'digest') renderDigest();
    }
  }
}

function renderDigestAiCard({ data, scopedPrs, scopedHumans, applyLocal, t }) {
  const cardEl = document.getElementById('digest-ai-card');
  if (!cardEl) return null;

  if (!data?.configured || !scopedHumans.length) {
    cardEl.hidden = true;
    cardEl.replaceChildren();
    return null;
  }

  const provider = data.aiProvider || 'off';
  if (provider === 'off') {
    const btn = h('button', { type: 'button' }, t.digestOpenSettings);
    btn.addEventListener('click', () => openSettings({ focusDigestAi: true }));
    cardEl.hidden = false;
    cardEl.replaceChildren(
      h('div', { class: 'digest-ai-disabled' },
        h('span', null, t.digestAiDisabled),
        btn,
      ),
    );
    return null;
  }

  const scopeKey = digestSummaryScopeKey(data, applyLocal, digestDefaultBranchOnly);
  const cacheBucket = `${applyLocal ? 'local' : 'all'}:${digestDefaultBranchOnly ? 'default' : 'any'}`;
  const serverCached = data.cachedSummaries?.[cacheBucket] || null;
  if (serverCached && !digestSummaryMap.has(scopeKey)) {
    digestSummaryMap.set(scopeKey, serverCached);
  }

  const summary = digestSummaryMap.get(scopeKey) || null;
  const errMsg = digestSummaryErrors.get(scopeKey) || null;
  const isLoading = digestSummaryLoadingKey === scopeKey;
  const providerLabel = t.digestAiProviderLabel[provider] || provider;

  // Auto-generate once per scope when opening the tab and no cached summary exists yet
  if (!summary && !errMsg && !isLoading) {
    loadDigestSummary({ period: data.period, localOnly: applyLocal, defaultBranchOnly: digestDefaultBranchOnly, force: false });
    return null;
  }

  const actionBtn = h('button', {
    type: 'button',
    class: 'action-btn labeled',
    disabled: isLoading,
  }, isLoading ? t.loading : (errMsg ? t.digestAiRetry : t.digestAiRegenerate));
  actionBtn.addEventListener('click', () => {
    loadDigestSummary({ period: data.period, localOnly: applyLocal, defaultBranchOnly: digestDefaultBranchOnly, force: true });
  });

  const headerKids = [
    h('span', { class: 'digest-ai-title' }, sparkleIcon(), t.digestAiTitle),
    badge('info', providerLabel),
    summary?.generatedAt && h('span', { class: 'digest-ai-meta' }, t.digestAiGeneratedAt(hhmm(summary.generatedAt, t))),
    h('span', { class: 'spacer' }),
    actionBtn,
  ].filter(Boolean);

  cardEl.hidden = false;

  if (isLoading && !summary) {
    cardEl.replaceChildren(
      h('div', { class: 'digest-ai-header' }, ...headerKids),
      h('p', { class: 'digest-ai-loading' }, t.digestAiGenerating),
    );
    return null;
  }

  if (errMsg && !summary) {
    cardEl.replaceChildren(
      h('div', { class: 'digest-ai-header' }, ...headerKids),
      h('p', { class: 'digest-ai-error' }, errMsg),
    );
    return null;
  }

  if (!summary) {
    cardEl.hidden = true;
    cardEl.replaceChildren();
    return null;
  }

  const refIndex = buildPrRefIndex(scopedPrs);
  const bodyKids = [
    h('div', { class: 'digest-ai-header' }, ...headerKids),
    errMsg && h('p', { class: 'digest-ai-error' }, errMsg),
    summary.headline && h('h3', { class: 'digest-ai-headline' }, summary.headline),
    summary.paragraph && h('p', { class: 'digest-ai-paragraph' }, summary.paragraph),
  ].filter(Boolean);

  if (summary.highlights?.length) {
    bodyKids.push(
      h('ul', { class: 'digest-ai-highlights' }, ...summary.highlights.map((hl) => {
        const refEls = (hl.refs || [])
          .map((rawRef) => refIndex.get(String(rawRef).trim().toLowerCase()))
          .filter(Boolean)
          .map((ref) => link('digest-ai-ref', ref.url, ref.label));
        return h('li', null,
          hl.topic && h('span', { class: 'digest-ai-topic' }, `${hl.topic} —`),
          h('span', null, hl.detail),
          refEls.length > 0 && h('span', { class: 'digest-ai-refs' }, ...refEls),
        );
      })),
    );
  }

  cardEl.replaceChildren(...bodyKids);
  return summary;
}

let digestCopyTimer = null;
let lastDigestView = null;

function renderDigest() {
  const t = ui(currentLang);
  applyViewTabsI18n(t);

  for (const btn of document.querySelectorAll('#digest-periods .seg-btn')) {
    const active = btn.dataset.period === digestPeriod;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const btn of document.querySelectorAll('#digest-groupby .seg-btn')) {
    const active = btn.dataset.group === digestGroupBy;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }

  const errEl = document.getElementById('digest-error');
  const metaEl = document.getElementById('digest-meta');
  const noticeEl = document.getElementById('digest-notice');
  const aiCardEl = document.getElementById('digest-ai-card');
  const statsEl = document.getElementById('digest-stats');
  const repoNav = document.getElementById('digest-repo-filter');
  const contentEl = document.getElementById('digest-content');
  const botsWrap = document.getElementById('digest-bots-wrap');
  const defaultBranchBtn = document.getElementById('digest-default-branch');
  const localBtn = document.getElementById('digest-local-only');
  const copyBtn = document.getElementById('digest-copy-md');

  if (digestLoading && !digestData) {
    errEl.hidden = true;
    noticeEl.hidden = true;
    if (aiCardEl) aiCardEl.hidden = true;
    statsEl.hidden = true;
    repoNav.hidden = true;
    botsWrap.hidden = true;
    if (defaultBranchBtn) defaultBranchBtn.hidden = true;
    localBtn.hidden = true;
    copyBtn.hidden = true;
    metaEl.textContent = t.loading;
    contentEl.replaceChildren();
    return;
  }

  if (!digestData) return;

  errEl.hidden = !digestData.error;
  errEl.textContent = digestData.error ? t.fetchError(digestData.error) : '';

  if (!digestData.configured) {
    metaEl.textContent = '';
    noticeEl.hidden = true;
    if (aiCardEl) aiCardEl.hidden = true;
    statsEl.hidden = true;
    repoNav.hidden = true;
    botsWrap.hidden = true;
    if (defaultBranchBtn) defaultBranchBtn.hidden = true;
    localBtn.hidden = true;
    copyBtn.hidden = true;
    const settingsBtn = h('button', { type: 'button', class: 'primary-btn' }, t.digestOpenSettings);
    settingsBtn.addEventListener('click', () => openSettings({ focusDigest: true }));
    contentEl.replaceChildren(
      h('div', { class: 'digest-empty-panel' },
        h('p', null, t.digestUnconfigured),
        settingsBtn,
      ),
    );
    return;
  }

  const rangeLabel = formatDateRange(digestData.from, digestData.to, t);
  const fetchedWhen = digestData.fetchedAt ? hhmm(digestData.fetchedAt, t) : '';
  metaEl.textContent = t.digestMeta(rangeLabel, digestData.filter, fetchedWhen);

  const allPrs = digestData.prs || [];
  const localSet = new Set(digestData.localRepos || []);
  const hasLocalOption = localSet.size > 0;
  localBtn.hidden = !hasLocalOption;
  if (hasLocalOption) {
    localBtn.textContent = t.digestLocalOnly(localSet.size);
    localBtn.classList.toggle('active', digestLocalOnly);
    localBtn.setAttribute('aria-pressed', String(digestLocalOnly));
  }
  const applyLocal = hasLocalOption && digestLocalOnly;

  const localFilteredPrs = applyLocal ? allPrs.filter((p) => localSet.has(p.repo)) : allPrs;
  const nonDefaultHumanCount = localFilteredPrs.filter((p) => !p.isBot && p.isDefaultBranch === false).length;
  if (defaultBranchBtn) {
    defaultBranchBtn.hidden = false;
    defaultBranchBtn.textContent = t.digestDefaultBranch;
    defaultBranchBtn.title = t.digestDefaultBranchTitle(nonDefaultHumanCount);
    defaultBranchBtn.classList.toggle('active', digestDefaultBranchOnly);
    defaultBranchBtn.setAttribute('aria-pressed', String(digestDefaultBranchOnly));
  }

  noticeEl.hidden = !digestData.truncated;
  noticeEl.textContent = digestData.truncated
    ? t.digestTruncated(allPrs.length, digestData.totalCount)
    : '';

  const scopedPrs = digestDefaultBranchOnly
    ? localFilteredPrs.filter((p) => p.isDefaultBranch !== false)
    : localFilteredPrs;
  const scopedHumans = scopedPrs.filter((p) => !p.isBot);
  const activeSummary = renderDigestAiCard({ data: digestData, scopedPrs, scopedHumans, applyLocal, t });

  // Build quick repo filter chips from human PRs in the current local/all scope
  const repoCounts = new Map();
  for (const p of scopedHumans) {
    repoCounts.set(p.repo, (repoCounts.get(p.repo) || 0) + 1);
  }
  const repos = [...repoCounts.entries()].sort((a, b) => b[1] - a[1] || short(a[0]).localeCompare(short(b[0])));
  if (digestSelectedRepo && !repoCounts.has(digestSelectedRepo)) digestSelectedRepo = null;

  if (repos.length >= 2) {
    const shortCounts = new Map();
    for (const [r] of repos) shortCounts.set(short(r), (shortCounts.get(short(r)) || 0) + 1);
    const makeChip = (repo, label, count) => {
      const active = digestSelectedRepo === repo;
      const btn = h(
        'button',
        {
          type: 'button',
          class: `chip${active ? ' active' : ''}`,
          'aria-pressed': String(active),
          title: repo || t.allRepos,
        },
        label,
        count > 0 && h('span', { class: 'count' }, count),
      );
      btn.addEventListener('click', () => {
        digestSelectedRepo = active && repo !== null ? null : repo;
        renderDigest();
      });
      return btn;
    };
    repoNav.hidden = false;
    repoNav.replaceChildren(
      makeChip(null, t.allRepos, scopedHumans.length),
      ...repos.map(([r, count]) => makeChip(r, shortCounts.get(short(r)) > 1 ? r : short(r), count)),
    );
  } else {
    repoNav.hidden = true;
    repoNav.replaceChildren();
  }

  const visiblePrs = digestSelectedRepo
    ? scopedPrs.filter((p) => p.repo === digestSelectedRepo)
    : scopedPrs;
  const humans = visiblePrs.filter((p) => !p.isBot);
  const bots = visiblePrs.filter((p) => p.isBot);

  const uniqueRepos = new Set(humans.map((p) => p.repo));
  const uniqueAuthors = new Set(humans.map((p) => p.author));
  const totalAdd = humans.reduce((acc, p) => acc + (p.additions || 0), 0);
  const totalDel = humans.reduce((acc, p) => acc + (p.deletions || 0), 0);

  statsEl.hidden = false;
  statsEl.replaceChildren(
    h('div', { class: 'stat-card' },
      h('span', { class: 'stat-value' }, String(humans.length)),
      h('span', { class: 'stat-label' }, t.digestStatPrs),
    ),
    h('div', { class: 'stat-card' },
      h('span', { class: 'stat-value' }, String(uniqueRepos.size)),
      h('span', { class: 'stat-label' }, t.digestStatRepos),
    ),
    h('div', { class: 'stat-card' },
      h('span', { class: 'stat-value' }, String(uniqueAuthors.size)),
      h('span', { class: 'stat-label' }, t.digestStatAuthors),
    ),
    h('div', { class: 'stat-card' },
      h('span', { class: 'stat-diff' },
        h('span', { class: 'ok' }, `+${totalAdd.toLocaleString(t.locale)}`),
        h('span', { class: 'ko' }, `−${totalDel.toLocaleString(t.locale)}`),
      ),
      h('span', { class: 'stat-label' }, t.digestStatDiff),
    ),
    h('div', { class: 'stat-card' },
      h('span', { class: 'stat-value neutral' }, String(bots.length)),
      h('span', { class: 'stat-label' }, t.digestStatBots),
    ),
  );

  lastDigestView = { data: digestData, humans, bots, summary: activeSummary };
  copyBtn.hidden = !humans.length && !bots.length;
  if (!copyBtn.classList.contains('copied')) {
    copyBtn.replaceChildren(copyIcon(), t.digestCopyMd);
  }

  const multiDay = Boolean(digestData.from && digestData.to && digestData.from !== digestData.to);

  if (!humans.length) {
    const emptyText = allPrs.some((p) => !p.isBot) ? t.digestEmptyFiltered : t.digestEmpty;
    contentEl.replaceChildren(
      h('div', { class: 'digest-empty-panel' }, h('p', null, emptyText)),
    );
  } else {
    const groups = groupDigestPrs(humans, digestGroupBy, t);
    contentEl.replaceChildren(
      h('div', { class: 'digest-groups' }, ...groups.map((g) => {
        const metaText = digestGroupBy === 'ticket' && g.repoCount > 1
          ? `${t.digestPrCount(g.items.length)} · ${t.digestRepoCount(g.repoCount)} · +${g.additions} −${g.deletions}`
          : `${t.digestPrCount(g.items.length)} · +${g.additions} −${g.deletions}`;
        return h('section', { class: 'digest-group' },
          h('div', { class: 'digest-group-header' },
            h('h3', { class: 'digest-group-title', title: g.titleAttr },
              digestGroupBy === 'ticket' && !g.isTicketless
                ? digestTicketEl(g.label, t)
                : g.label,
            ),
            h('span', { class: 'digest-group-meta' }, metaText),
          ),
          h('ul', { class: 'digest-list' }, ...g.items.map((p) => digestRow(p, {
            showRepo: digestGroupBy === 'ticket',
            showTicket: digestGroupBy === 'repo',
            multiDay,
          }, t))),
        );
      })),
    );
  }

  botsWrap.hidden = !bots.length;
  document.getElementById('digest-bots-title').textContent = t.botsTitle(bots.length);
  document.getElementById('digest-bots').replaceChildren(
    ...bots.map((p) => digestRow(p, { showRepo: true, showTicket: false, multiDay }, t)),
  );
}

async function loadDigest(method = 'GET', period = digestPeriod) {
  if (updatingApp) return;
  const seq = ++digestRequestSeq;
  digestLoading = true;
  if (!digestData || digestData.period !== period) {
    digestData = null;
    if (activeView === 'digest') renderDigest();
  }
  try {
    const res = method === 'POST'
      ? await fetch('/api/digest/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ period }),
        })
      : await fetch(`/api/digest?period=${encodeURIComponent(period)}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (seq !== digestRequestSeq) return;
    digestData = data;
    if (period === 'last-workday' && data.configured) {
      const humanCount = (data.prs || []).filter((p) => !p.isBot && p.isDefaultBranch !== false).length;
      renderDigestTabBadge({ configured: true, humanCount });
    } else if (period === 'last-workday' && !data.configured) {
      renderDigestTabBadge({ configured: false });
    }
    if (activeView === 'digest') renderDigest();
  } catch (e) {
    if (seq !== digestRequestSeq) return;
    const errEl = document.getElementById('digest-error');
    if (errEl) {
      errEl.hidden = false;
      errEl.textContent = ui(currentLang).unreachable(e.message);
    }
  } finally {
    if (seq === digestRequestSeq) digestLoading = false;
  }
}

function setActiveView(view) {
  activeView = view === 'digest' ? 'digest' : 'dashboard';
  const dashPanel = document.getElementById('view-dashboard');
  const digPanel = document.getElementById('view-digest');
  const dashTab = document.getElementById('tab-dashboard');
  const digTab = document.getElementById('tab-digest');
  const isDigest = activeView === 'digest';

  dashPanel.hidden = isDigest;
  digPanel.hidden = !isDigest;
  dashTab.classList.toggle('active', !isDigest);
  dashTab.setAttribute('aria-selected', String(!isDigest));
  digTab.classList.toggle('active', isDigest);
  digTab.setAttribute('aria-selected', String(isDigest));

  if (isDigest) {
    if (!digestData || digestData.period !== digestPeriod) {
      loadDigest('GET', digestPeriod);
    } else {
      renderDigest();
    }
  }
}

async function triggerRefresh() {
  const btn = document.getElementById('refresh');
  if (btn.disabled) return;
  btn.disabled = true;
  if (activeView === 'digest') {
    await loadDigest('POST', digestPeriod);
  } else {
    await load('POST');
  }
  btn.disabled = false;
}

document.getElementById('refresh').addEventListener('click', triggerRefresh);
document.getElementById('update-btn').addEventListener('click', triggerUpdate);

let settingsAppVersion = '';
let settingsIsDemo = false;

function renderSettingsUpdate(update, version, isDemo, t) {
  const verEl = document.getElementById('settings-update-version');
  const statusEl = document.getElementById('settings-update-status');
  const commitsEl = document.getElementById('settings-update-commits');
  const checkBtn = document.getElementById('settings-update-check');
  const applyBtn = document.getElementById('settings-update-apply');
  if (!verEl || !statusEl || !commitsEl || !checkBtn || !applyBtn) return;

  const sha = update?.currentSha ? ` (${update.currentSha})` : '';
  verEl.textContent = version ? `v${version}${sha}` : (update?.currentSha || 'PR Dashboard');
  statusEl.className = 'settings-update-status';
  commitsEl.replaceChildren();
  commitsEl.hidden = true;
  checkBtn.disabled = Boolean(isDemo || updatingApp);
  if (!checkBtn.dataset.checking) checkBtn.textContent = t.settingsUpdateCheck;

  if (isDemo || !update?.supported) {
    statusEl.textContent = t.settingsUpdateUnsupported;
    applyBtn.hidden = true;
    return;
  }

  if (update.available && update.behind > 0) {
    statusEl.textContent = update.dirty
      ? t.settingsUpdateDirty(update.behind)
      : t.settingsUpdateAvailable(update.behind);
    statusEl.classList.add(update.dirty ? 'dirty' : 'available');
    if (update.commits?.length) {
      commitsEl.replaceChildren(
        ...update.commits.map((c) => h('li', {}, c.sha ? h('code', {}, c.sha) : '', c.subject)),
      );
      commitsEl.hidden = false;
    }
    applyBtn.hidden = false;
    applyBtn.disabled = Boolean(update.dirty || updatingApp);
    applyBtn.classList.toggle('dirty', Boolean(update.dirty));
    if (!updatingApp) applyBtn.replaceChildren(updateIcon(), t.settingsUpdateApply);
    return;
  }

  statusEl.textContent = t.settingsUpdateUpToDate;
  applyBtn.hidden = true;
}

async function checkUpdatesNow() {
  const checkBtn = document.getElementById('settings-update-check');
  const errEl = document.getElementById('settings-error');
  if (!checkBtn || checkBtn.disabled || updatingApp) return;
  const t = ui(currentLang);
  errEl.hidden = true;
  checkBtn.disabled = true;
  checkBtn.dataset.checking = '1';
  checkBtn.textContent = t.settingsUpdateChecking;
  try {
    const res = await fetch('/api/update/check', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.state) {
      lastState = data.state;
      renderUpdateButton(data.state.update, ui(currentLang));
    } else if (data.update) {
      renderUpdateButton(data.update, ui(currentLang));
    }
    delete checkBtn.dataset.checking;
    renderSettingsUpdate(data.update || data.state?.update, settingsAppVersion, settingsIsDemo, ui(currentLang));
  } catch (e) {
    delete checkBtn.dataset.checking;
    checkBtn.disabled = false;
    checkBtn.textContent = ui(currentLang).settingsUpdateCheck;
    errEl.hidden = false;
    errEl.textContent = e.message;
  }
}

function applySettingsI18n(t) {
  const btn = document.getElementById('settings-btn');
  if (btn) {
    btn.title = t.settingsTitle;
    btn.setAttribute('aria-label', t.settingsTitle);
    btn.replaceChildren(settingsIcon());
  }
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('settings-title', t.settingsTitle);
  setText('settings-general-title', t.settingsGeneral);
  setText('settings-local-title', t.settingsLocal);
  setText('settings-updates-title', t.settingsUpdates);
  setText('lbl-lang', t.settingsLang);
  setText('opt-lang-auto', t.settingsLangAuto);
  setText('lbl-poll', t.settingsPoll);
  setText('lbl-stale', t.settingsStale);
  setText('lbl-filter', t.settingsFilter);
  setText('lbl-ticket-url', t.settingsTicketUrl);
  setText('settings-ticket-url-hint', t.settingsTicketUrlHint);
  setText('lbl-digest-filter', t.settingsDigestFilter);
  setText('settings-digest-filter-hint', t.settingsDigestFilterHint);
  setText('lbl-digest-ai', t.settingsDigestAi);
  setText('opt-digest-ai-off', t.settingsDigestAiOff);
  setText('settings-digest-ai-hint', t.settingsDigestAiHint);
  setText('lbl-notify', t.settingsNotify);
  setText('lbl-ide', t.settingsIde);
  setText('lbl-action-ai', t.settingsActionAi);
  setText('opt-action-ai-off', t.settingsActionAiOff);
  setText('lbl-gh-actions', t.settingsGhActions);
  setText('lbl-repos-dirs', t.settingsReposDirs);
  setText('settings-cancel', t.settingsCancel);
  const saveBtn = document.getElementById('settings-save');
  if (saveBtn && !saveBtn.disabled) saveBtn.textContent = t.settingsSave;
  const closeBtn = document.getElementById('settings-close');
  if (closeBtn) closeBtn.setAttribute('aria-label', t.settingsClose);
  const checkBtn = document.getElementById('settings-update-check');
  if (checkBtn && !checkBtn.dataset.checking) checkBtn.textContent = t.settingsUpdateCheck;
}

async function openSettings({ focusDigest = false, focusDigestAi = false } = {}) {
  const dialog = document.getElementById('settings-dialog');
  const errEl = document.getElementById('settings-error');
  const demoNote = document.getElementById('settings-demo-note');
  const saveBtn = document.getElementById('settings-save');
  const t = ui(currentLang);
  errEl.hidden = true;
  errEl.textContent = '';

  try {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const cfg = await res.json();

    document.getElementById('set-lang').value = cfg.lang || 'auto';
    document.getElementById('set-poll').value = String(cfg.pollSeconds ?? 120);
    document.getElementById('set-stale').value = String(cfg.staleDays ?? 3);
    document.getElementById('set-filter').value = cfg.filter || '';
    document.getElementById('set-ticket-url').value = cfg.ticketUrlTemplate || '';
    document.getElementById('set-digest-filter').value = cfg.digestFilter || '';
    document.getElementById('set-digest-ai').value = cfg.digestAi || 'off';
    document.getElementById('set-notify').checked = Boolean(cfg.notify);
    document.getElementById('set-action-ai').value = cfg.actionAi || (cfg.claude ? 'claude' : 'off');
    document.getElementById('set-gh-actions').checked = Boolean(cfg.ghActions);
    document.getElementById('set-repos-dirs').value = (cfg.reposDirs || []).join('\n');

    const ideSel = document.getElementById('set-ide');
    ideSel.replaceChildren(
      h('option', { value: '' }, t.settingsIdeNone),
      ...(cfg.ideOptions || []).map((o) => h('option', { value: o.id }, `${o.label} (${o.id})`)),
    );
    ideSel.value = cfg.ide || '';

    settingsAppVersion = cfg.version || '';
    settingsIsDemo = Boolean(cfg.demo);
    document.getElementById('settings-repos-hint').textContent = t.settingsReposHint(cfg.detectedReposCount || 0);
    renderSettingsUpdate(lastState?.update, settingsAppVersion, settingsIsDemo, t);
    demoNote.hidden = !cfg.demo;
    demoNote.textContent = cfg.demo ? t.settingsDemoNote : '';
    saveBtn.disabled = Boolean(cfg.demo);
    saveBtn.textContent = t.settingsSave;
    dialog.showModal();
    if (focusDigest) document.getElementById('set-digest-filter')?.focus();
    else if (focusDigestAi) document.getElementById('set-digest-ai')?.focus();
  } catch (e) {
    const err = document.getElementById('error');
    err.hidden = false;
    err.textContent = e.message;
  }
}

async function submitSettings(ev) {
  ev.preventDefault();
  const dialog = document.getElementById('settings-dialog');
  const errEl = document.getElementById('settings-error');
  const saveBtn = document.getElementById('settings-save');
  const t = ui(currentLang);

  const reposDirs = document.getElementById('set-repos-dirs').value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const payload = {
    lang: document.getElementById('set-lang').value,
    pollSeconds: Number(document.getElementById('set-poll').value),
    staleDays: Number(document.getElementById('set-stale').value),
    filter: document.getElementById('set-filter').value.trim(),
    ticketUrlTemplate: document.getElementById('set-ticket-url').value.trim(),
    digestFilter: document.getElementById('set-digest-filter').value.trim(),
    digestAi: document.getElementById('set-digest-ai').value,
    notify: document.getElementById('set-notify').checked,
    ide: document.getElementById('set-ide').value,
    actionAi: document.getElementById('set-action-ai').value,
    ghActions: document.getElementById('set-gh-actions').checked,
    reposDirs,
  };

  errEl.hidden = true;
  saveBtn.disabled = true;
  saveBtn.textContent = t.settingsSaving;
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.state) render(data.state);
    digestData = null;
    digestSummaryErrors.clear();
    if (activeView === 'digest') loadDigest('GET', digestPeriod);
    dialog.close();
  } catch (e) {
    errEl.hidden = false;
    errEl.textContent = e.message;
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = ui(currentLang).settingsSave;
  }
}

document.getElementById('settings-btn').addEventListener('click', () => openSettings());
document.getElementById('tab-dashboard').addEventListener('click', () => setActiveView('dashboard'));
document.getElementById('tab-digest').addEventListener('click', () => setActiveView('digest'));
for (const btn of document.querySelectorAll('#digest-periods .seg-btn')) {
  btn.addEventListener('click', () => {
    const next = btn.dataset.period;
    if (!next || next === digestPeriod) return;
    digestPeriod = next;
    digestSelectedRepo = null;
    loadDigest('GET', digestPeriod);
  });
}
for (const btn of document.querySelectorAll('#digest-groupby .seg-btn')) {
  btn.addEventListener('click', () => {
    const next = btn.dataset.group;
    if (!next || next === digestGroupBy) return;
    digestGroupBy = next;
    saveStorage(DIGEST_GROUP_KEY, digestGroupBy);
    renderDigest();
  });
}
document.getElementById('digest-default-branch').addEventListener('click', () => {
  digestDefaultBranchOnly = !digestDefaultBranchOnly;
  digestSelectedRepo = null;
  saveStorage(DIGEST_DEFAULT_BRANCH_KEY, digestDefaultBranchOnly ? '1' : '0');
  renderDigest();
});
document.getElementById('digest-local-only').addEventListener('click', () => {
  digestLocalOnly = !digestLocalOnly;
  digestSelectedRepo = null;
  saveStorage(DIGEST_LOCAL_KEY, digestLocalOnly ? '1' : '0');
  renderDigest();
});
document.getElementById('digest-copy-md').addEventListener('click', async () => {
  if (!lastDigestView) return;
  const copyBtn = document.getElementById('digest-copy-md');
  const t = ui(currentLang);
  try {
    const md = formatDigestMarkdown(lastDigestView.data, {
      humans: lastDigestView.humans,
      bots: lastDigestView.bots,
      groupBy: digestGroupBy,
      summary: lastDigestView.summary,
    }, t);
    await copyText(md);
    copyBtn.replaceChildren(checkIcon(), t.copied);
    copyBtn.classList.add('copied');
    clearTimeout(digestCopyTimer);
    digestCopyTimer = setTimeout(() => {
      copyBtn.replaceChildren(copyIcon(), ui(currentLang).digestCopyMd);
      copyBtn.classList.remove('copied');
    }, 1500);
  } catch {
    // Ignore clipboard failures
  }
});
document.getElementById('settings-update-check').addEventListener('click', checkUpdatesNow);
document.getElementById('settings-update-apply').addEventListener('click', triggerUpdate);
document.getElementById('settings-form').addEventListener('submit', submitSettings);
document.getElementById('settings-close').addEventListener('click', () => document.getElementById('settings-dialog').close());
document.getElementById('settings-cancel').addEventListener('click', () => document.getElementById('settings-dialog').close());
document.getElementById('settings-dialog').addEventListener('click', (ev) => {
  if (ev.target === ev.currentTarget) ev.currentTarget.close();
});

document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = currentTheme === 'dark' ? 'light' : 'dark';
  saveTheme(next);
  applyTheme(next);
});

document.getElementById('following-add').addEventListener('click', submitFollow);
document.getElementById('following-input').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    submitFollow();
  } else if (ev.key === 'Escape') {
    showFollowingError('');
    ev.target.blur();
  }
});

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

document.getElementById('search-input').addEventListener('input', (ev) => {
  searchQuery = ev.target.value;
  updateSearchControls();
  if (lastState) render(lastState);
});
document.getElementById('search-input').addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    ev.preventDefault();
    if (searchQuery) setSearchQuery('');
    ev.target.blur();
  }
});
document.getElementById('search-clear').addEventListener('click', () => {
  setSearchQuery('');
  document.getElementById('search-input').focus();
});

document.addEventListener('keydown', (ev) => {
  if (document.getElementById('settings-dialog')?.open) return;
  if ((ev.key === 'k' || ev.key === 'K') && (ev.ctrlKey || ev.metaKey) && !ev.altKey) {
    ev.preventDefault();
    if (activeView !== 'dashboard') setActiveView('dashboard');
    const input = document.getElementById('search-input');
    input?.focus();
    input?.select();
    return;
  }
  if (isTypingTarget(document.activeElement)) return;
  if (ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    if (activeView !== 'dashboard') setActiveView('dashboard');
    const input = document.getElementById('search-input');
    input?.focus();
    input?.select();
  } else if (ev.key === '1' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    setActiveView('dashboard');
  } else if (ev.key === '2' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    setActiveView('digest');
  } else if (ev.key === 'Escape') {
    if (activeView === 'digest' && digestSelectedRepo) {
      digestSelectedRepo = null;
      renderDigest();
    } else if (activeView === 'dashboard' && (selectedRepo || selectedFollowUser || searchQuery) && lastState) {
      selectedRepo = null;
      selectedFollowUser = null;
      setSearchQuery('');
    }
  } else if ((ev.key === 'r' || ev.key === 'R') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    triggerRefresh();
  }
});

applyTheme(currentTheme);
applySettingsI18n(ui(currentLang));
applyViewTabsI18n(ui(currentLang));
load();
setInterval(load, 20_000);
