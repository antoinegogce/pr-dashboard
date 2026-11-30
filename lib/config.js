'use strict';
// Settings come from (lowest to highest priority): defaults, ~/.pr-dashboard/config.json,
// PRD_* environment variables, then command-line flags.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LANGS } = require('./i18n');

const DATA_DIR = process.env.PRD_HOME || path.join(os.homedir(), '.pr-dashboard');
const LOG_FILE = path.join(DATA_DIR, 'dashboard.log');

const DEFAULTS = { port: 4747, pollSeconds: 60, staleDays: 3, notify: true, filter: '', lang: null };
const ENV_KEYS = {
  port: 'PRD_PORT', pollSeconds: 'PRD_POLL_SECONDS', staleDays: 'PRD_STALE_DAYS',
  notify: 'PRD_NOTIFY', filter: 'PRD_FILTER', lang: 'PRD_LANG',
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
  let lang = raw.lang ? String(raw.lang).trim().toLowerCase() : null;
  if (lang && !LANGS.includes(lang)) {
    warnings.push(`Unsupported "lang" (${JSON.stringify(raw.lang)}), supported: ${LANGS.join(', ')}`);
    lang = null;
  }
  return {
    port: Math.trunc(num('port', 1, 65535)),
    pollSeconds: num('pollSeconds', 15, 3600),
    staleDays: num('staleDays', 1, 365),
    notify: notify ?? true,
    filter: String(raw.filter ?? '').trim(),
    lang: lang || detectLang(env),
  };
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

module.exports = { loadConfig, detectLang, DATA_DIR, LOG_FILE, DEFAULTS, ENV_KEYS };
