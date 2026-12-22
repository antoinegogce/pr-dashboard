'use strict';
// Settings come from (lowest to highest priority): defaults, ~/.pr-dashboard/config.json,
// PRD_* environment variables, then command-line flags.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LANGS } = require('./i18n');
const { hasDigestScope } = require('./digest');

const DATA_DIR = process.env.PRD_HOME || path.join(os.homedir(), '.pr-dashboard');
const LOG_FILE = path.join(DATA_DIR, 'dashboard.log');
const MAX_FOLLOWING = 20;
const MAX_REPOS_DIRS = 20;
// GitHub usernames: 1-39 chars, alphanumeric or single hyphens, cannot start or end with a hyphen.
const LOGIN_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
const REPO_RE = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i;
const ALLOWED_IDES = [
  'cursor', 'code', 'code-insiders', 'idea', 'idea64', 'webstorm',
  'pycharm', 'goland', 'rider', 'rubymine', 'phpstorm', 'clion', 'zed', 'subl',
];
const ALLOWED_DIGEST_AI = ['off', 'claude', 'agent'];
const ALLOWED_ACTION_AI = ['off', 'claude', 'agent'];

const DEFAULTS = {
  port: 4747,
  pollSeconds: 120,
  staleDays: 3,
  notify: true,
  filter: '',
  digestFilter: '',
  digestAi: 'off',
  lang: null,
  following: [],
  ide: null,
  claude: false,
  actionAi: 'off',
  ghActions: false,
  ticketUrlTemplate: '',
  reposDirs: [],
  repoPaths: {},
};
const ENV_KEYS = {
  port: 'PRD_PORT',
  pollSeconds: 'PRD_POLL_SECONDS',
  staleDays: 'PRD_STALE_DAYS',
  notify: 'PRD_NOTIFY',
  filter: 'PRD_FILTER',
  digestFilter: 'PRD_DIGEST_FILTER',
  digestAi: 'PRD_DIGEST_AI',
  lang: 'PRD_LANG',
  following: 'PRD_FOLLOWING',
  ide: 'PRD_IDE',
  claude: 'PRD_CLAUDE',
  actionAi: 'PRD_ACTION_AI',
  ghActions: 'PRD_GH_ACTIONS',
  ticketUrlTemplate: 'PRD_TICKET_URL_TEMPLATE',
  reposDirs: 'PRD_REPOS_DIRS',
};

function detectLang(env = process.env) {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || '';
  return /^fr/i.test(locale) ? 'fr' : 'en';
}

const defined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== ''));

function toBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v).trim();
  if (/^(1|true|yes|on)$/i.test(s)) return true;
  if (/^(0|false|no|off)$/i.test(s)) return false;
  return undefined;
}

function normalizeLogin(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '');
  if (!LOGIN_RE.test(cleaned)) return null;
  return cleaned.toLowerCase();
}

function parseFollowing(raw, warnings) {
  if (raw == null || raw === '') return [];
  let entries;
  if (Array.isArray(raw)) {
    entries = raw;
  } else if (typeof raw === 'string') {
    entries = raw.split(/[\s,]+/).filter(Boolean);
  } else {
    warnings.push(`Invalid "following" (${JSON.stringify(raw)}), using []`);
    return [];
  }

  const seen = new Set();
  const result = [];
  for (const item of entries) {
    const login = normalizeLogin(item);
    if (!login) {
      warnings.push(`Ignoring invalid GitHub username in "following": ${JSON.stringify(item)}`);
      continue;
    }
    if (seen.has(login)) continue;
    if (result.length >= MAX_FOLLOWING) {
      warnings.push(`"following" exceeds maximum of ${MAX_FOLLOWING} users; truncating`);
      break;
    }
    seen.add(login);
    result.push(login);
  }
  return result;
}

function parseReposDirs(raw, warnings) {
  if (raw == null || raw === '') return [];
  let entries;
  if (Array.isArray(raw)) {
    entries = raw;
  } else if (typeof raw === 'string') {
    const sep = path.delimiter === ':' ? /[:,]/ : /[;,]/;
    entries = raw.split(sep).map((s) => s.trim()).filter(Boolean);
  } else {
    warnings.push(`Invalid "reposDirs" (${JSON.stringify(raw)}), using []`);
    return [];
  }
  const out = [];
  for (const item of entries) {
    if (typeof item !== 'string' || !item.trim()) {
      warnings.push(`Ignoring invalid entry in "reposDirs": ${JSON.stringify(item)}`);
      continue;
    }
    out.push(item.trim());
  }
  return [...new Set(out)];
}

function parseRepoPaths(raw, warnings) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`Invalid "repoPaths" (${JSON.stringify(raw)}), using {}`);
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!REPO_RE.test(k) || typeof v !== 'string' || !v.trim()) {
      warnings.push(`Ignoring invalid "repoPaths" entry "${k}"`);
      continue;
    }
    out[k.toLowerCase()] = v.trim();
  }
  return out;
}

function isValidTicketUrlTemplate(tpl) {
  if (typeof tpl !== 'string') return false;
  const trimmed = tpl.trim();
  if (!trimmed) return true;
  if (trimmed.length > 250 || /[\r\n\0\s]/.test(trimmed)) return false;
  if (!trimmed.includes('{key}')) return false;
  try {
    const parsed = new URL(trimmed.replace(/\{key\}/g, 'TEST-1'));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validate(raw, warnings, env) {
  const num = (key, min, max) => {
    const v = raw[key];
    const n = (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) ? Number(v) : NaN;
    if (Number.isFinite(n) && n >= min && n <= max) return n;
    warnings.push(`Invalid "${key}" (${JSON.stringify(raw[key])}), using ${DEFAULTS[key]}`);
    return DEFAULTS[key];
  };
  const notify = toBool(raw.notify);
  if (notify === undefined) warnings.push(`Invalid "notify" (${JSON.stringify(raw.notify)}), using true`);
  const claude = toBool(raw.claude);
  if (claude === undefined) warnings.push(`Invalid "claude" (${JSON.stringify(raw.claude)}), using false`);
  const ghActions = toBool(raw.ghActions);
  if (ghActions === undefined) warnings.push(`Invalid "ghActions" (${JSON.stringify(raw.ghActions)}), using false`);

  let lang = raw.lang ? String(raw.lang).trim().toLowerCase() : null;
  if (lang && !LANGS.includes(lang)) {
    warnings.push(`Unsupported "lang" (${JSON.stringify(raw.lang)}), supported: ${LANGS.join(', ')}`);
    lang = null;
  }

  let ide = raw.ide ? String(raw.ide).trim().toLowerCase() : null;
  if (ide && !ALLOWED_IDES.includes(ide)) {
    warnings.push(`Unsupported "ide" (${JSON.stringify(raw.ide)}), supported: ${ALLOWED_IDES.join(', ')}`);
    ide = null;
  }

  let digestAi = raw.digestAi ? String(raw.digestAi).trim().toLowerCase() : 'off';
  if (!ALLOWED_DIGEST_AI.includes(digestAi)) {
    warnings.push(`Unsupported "digestAi" (${JSON.stringify(raw.digestAi)}), supported: ${ALLOWED_DIGEST_AI.join(', ')}`);
    digestAi = 'off';
  }

  let actionAi = raw.actionAi ? String(raw.actionAi).trim().toLowerCase() : 'off';
  if (!ALLOWED_ACTION_AI.includes(actionAi)) {
    warnings.push(`Unsupported "actionAi" (${JSON.stringify(raw.actionAi)}), supported: ${ALLOWED_ACTION_AI.join(', ')}`);
    actionAi = 'off';
  }

  let ticketUrlTemplate = String(raw.ticketUrlTemplate ?? '').trim();
  if (ticketUrlTemplate && !isValidTicketUrlTemplate(ticketUrlTemplate)) {
    warnings.push(`Invalid "ticketUrlTemplate" (${JSON.stringify(raw.ticketUrlTemplate)}), must be an http(s) URL containing "{key}"`);
    ticketUrlTemplate = '';
  }

  return {
    port: Math.trunc(num('port', 1, 65535)),
    pollSeconds: num('pollSeconds', 15, 3600),
    staleDays: num('staleDays', 1, 365),
    notify: notify ?? true,
    filter: String(raw.filter ?? '').trim(),
    digestFilter: String(raw.digestFilter ?? '').trim(),
    digestAi,
    lang: lang || detectLang(env),
    following: parseFollowing(raw.following, warnings),
    ide,
    claude: claude ?? false,
    actionAi,
    ghActions: ghActions ?? false,
    ticketUrlTemplate,
    reposDirs: parseReposDirs(raw.reposDirs, warnings),
    repoPaths: parseRepoPaths(raw.repoPaths, warnings),
  };
}

function resolveActionAi(config) {
  const explicit = config?.actionAi ? String(config.actionAi).trim().toLowerCase() : 'off';
  if (explicit === 'claude' || explicit === 'agent') return explicit;
  return config?.claude ? 'claude' : 'off';
}

function loadConfig({ env = process.env, flags = {} } = {}) {
  const warnings = [];
  const dataDir = env.PRD_HOME || DATA_DIR;
  const configFile = env.PRD_CONFIG || path.join(dataDir, 'config.json');
  let fromFile = {};
  if (fs.existsSync(configFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('config file must contain a JSON object');
      }
      fromFile = parsed;
      for (const key of Object.keys(fromFile)) {
        if (!(key in DEFAULTS)) warnings.push(`Unknown setting "${key}" in ${configFile}`);
      }
    } catch (e) {
      warnings.push(`Ignoring ${configFile}: ${e.message}`);
      fromFile = {};
    }
  }
  const fromEnv = Object.fromEntries(Object.entries(ENV_KEYS).map(([k, name]) => [k, env[name]]));
  const raw = { ...DEFAULTS, ...defined(fromFile), ...defined(fromEnv), ...defined(flags) };
  return { config: validate(raw, warnings, env), warnings, configFile };
}

// Throws instead of saving when the existing file cannot be parsed: writing the patch alone would
// silently erase every other setting the user has in there.
function saveConfigPatch(configFile, patch) {
  let existing = {};
  const raw = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';
  if (raw.trim()) {
    let problem = null;
    try {
      existing = JSON.parse(raw);
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) problem = 'it must contain a JSON object';
    } catch (e) {
      problem = e.message;
    }
    if (problem) {
      const err = new Error(`Nothing was saved: ${configFile} is not valid (${problem}). Fix the file, then try again.`);
      err.statusCode = 409;
      throw err;
    }
  }
  const next = { ...existing };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  fs.mkdirSync(path.dirname(configFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configFile, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

function saveFollowing(configFile, list) {
  saveConfigPatch(configFile, { following: list });
}

function validateSettingsUpdate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const err = new Error('Invalid settings payload');
    err.statusCode = 400;
    throw err;
  }
  const fail = (msg) => {
    const err = new Error(msg);
    err.statusCode = 400;
    throw err;
  };
  const patch = {};

  if ('pollSeconds' in input) {
    const n = Number(input.pollSeconds);
    if (!Number.isFinite(n) || n < 15 || n > 3600) fail('pollSeconds must be between 15 and 3600');
    patch.pollSeconds = Math.round(n);
  }
  if ('staleDays' in input) {
    const n = Number(input.staleDays);
    if (!Number.isFinite(n) || n < 1 || n > 365) fail('staleDays must be between 1 and 365');
    patch.staleDays = Math.round(n);
  }
  if ('notify' in input) {
    const b = toBool(input.notify);
    if (b === undefined) fail('notify must be a boolean');
    patch.notify = b;
  }
  if ('filter' in input) {
    if (typeof input.filter !== 'string') fail('filter must be a string');
    const f = input.filter.trim();
    if (f.length > 200 || /[\r\n]/.test(f)) fail('filter must be a single line of at most 200 characters');
    patch.filter = f;
  }
  if ('digestFilter' in input) {
    if (typeof input.digestFilter !== 'string') fail('digestFilter must be a string');
    const df = input.digestFilter.trim();
    if (df.length > 200 || /[\r\n]/.test(df)) fail('digestFilter must be a single line of at most 200 characters');
    if (df && !hasDigestScope(df)) {
      fail('digestFilter must include org:, repo:, user:, or owner: (e.g. org:acme)');
    }
    patch.digestFilter = df;
  }
  if ('digestAi' in input) {
    const raw = input.digestAi == null ? 'off' : String(input.digestAi).trim().toLowerCase();
    if (!ALLOWED_DIGEST_AI.includes(raw)) {
      fail(`Unsupported digestAi "${raw}" (expected ${ALLOWED_DIGEST_AI.join(', ')})`);
    }
    patch.digestAi = raw;
  }
  if ('lang' in input) {
    const raw = input.lang == null ? '' : String(input.lang).trim().toLowerCase();
    if (raw === '' || raw === 'auto') {
      patch.lang = null;
    } else if (LANGS.includes(raw)) {
      patch.lang = raw;
    } else {
      fail(`Unsupported lang "${raw}" (expected auto, ${LANGS.join(', ')})`);
    }
  }
  if ('ide' in input) {
    const raw = input.ide == null ? '' : String(input.ide).trim().toLowerCase();
    if (raw === '') {
      patch.ide = null;
    } else if (ALLOWED_IDES.includes(raw)) {
      patch.ide = raw;
    } else {
      fail(`Unsupported IDE "${raw}"`);
    }
  }
  if ('claude' in input) {
    const b = toBool(input.claude);
    if (b === undefined) fail('claude must be a boolean');
    patch.claude = b;
  }
  if ('actionAi' in input) {
    const raw = input.actionAi == null ? 'off' : String(input.actionAi).trim().toLowerCase();
    if (!ALLOWED_ACTION_AI.includes(raw)) {
      fail(`Unsupported actionAi "${raw}" (expected ${ALLOWED_ACTION_AI.join(', ')})`);
    }
    patch.actionAi = raw;
    if (!('claude' in patch)) {
      patch.claude = raw === 'claude';
    }
  }
  if ('ghActions' in input) {
    const b = toBool(input.ghActions);
    if (b === undefined) fail('ghActions must be a boolean');
    patch.ghActions = b;
  }
  if ('ticketUrlTemplate' in input) {
    if (typeof input.ticketUrlTemplate !== 'string') fail('ticketUrlTemplate must be a string');
    const tpl = input.ticketUrlTemplate.trim();
    if (tpl && !isValidTicketUrlTemplate(tpl)) {
      fail('ticketUrlTemplate must be an http(s) URL containing "{key}" (e.g. https://jira.example.com/browse/{key})');
    }
    patch.ticketUrlTemplate = tpl;
  }
  if ('reposDirs' in input) {
    if (!Array.isArray(input.reposDirs)) fail('reposDirs must be an array of paths');
    const seen = new Set();
    const cleaned = [];
    for (const item of input.reposDirs) {
      if (typeof item !== 'string') fail('reposDirs entries must be strings');
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (/[\r\n\0]/.test(trimmed)) fail('reposDirs entries cannot contain control characters');
      if (seen.has(trimmed)) continue;
      if (cleaned.length >= MAX_REPOS_DIRS) fail(`reposDirs cannot exceed ${MAX_REPOS_DIRS} directories`);
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
    patch.reposDirs = cleaned;
  }

  return patch;
}

module.exports = {
  loadConfig,
  saveConfigPatch,
  saveFollowing,
  validateSettingsUpdate,
  resolveActionAi,
  isValidTicketUrlTemplate,
  normalizeLogin,
  detectLang,
  DATA_DIR,
  LOG_FILE,
  DEFAULTS,
  ENV_KEYS,
  MAX_FOLLOWING,
  MAX_REPOS_DIRS,
  ALLOWED_IDES,
  ALLOWED_DIGEST_AI,
  ALLOWED_ACTION_AI,
};
