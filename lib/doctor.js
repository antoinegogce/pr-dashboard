'use strict';
// Environment & configuration diagnostics (`pr-dashboard doctor`).

const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');
const { loadConfig } = require('./config');
const { checkNotifyTool } = require('./notify');
const { isAutostartInstalled } = require('./autostart');

function parseScopes(authOutput) {
  const match = authOutput.match(/Token scopes:\s*(.+)/i);
  if (!match) return null;
  return match[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function runDoctor({ env = process.env, flags = {}, platform = process.platform } = {}) {
  const checks = [];
  const add = (status, label, detail = '', hint = '') => checks.push({ status, label, detail, hint });

  // 1. Node.js >= 20
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor >= 20) {
    add('ok', 'Node.js', `v${process.versions.node} (>= 20 required)`);
  } else {
    add('fail', 'Node.js', `v${process.versions.node} is too old`, 'Install Node.js 20 or newer.');
  }

  // 2. gh installed
  let ghInstalled = false;
  try {
    const out = execFileSync('gh', ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
    const firstLine = out.split(/\r?\n/)[0].trim();
    ghInstalled = true;
    add('ok', 'GitHub CLI (gh)', firstLine);
  } catch (e) {
    add('fail', 'GitHub CLI (gh)', e.code === 'ENOENT' ? 'Not found in PATH' : e.message, 'Install from https://cli.github.com/');
  }

  // 3. gh authenticated & 4. scopes (repo, read:org)
  if (ghInstalled) {
    const authRes = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    const authOut = `${authRes.stdout || ''}\n${authRes.stderr || ''}`.trim();
    const authOk = !authRes.error && authRes.status === 0;

    if (authOk) {
      const acctMatch = authOut.match(/Logged in to [^\s]+ account ([^\s(]+)/i);
      add('ok', 'gh authentication', acctMatch ? `Logged in as ${acctMatch[1]}` : 'Logged in');

      const scopes = parseScopes(authOut);
      if (scopes === null) {
        add('warn', 'gh token scopes', 'Could not detect classic token scopes from gh auth status', 'Ensure your token can read repositories and organizations (repo, read:org).');
      } else {
        const missing = ['repo', 'read:org'].filter((s) => !scopes.includes(s));
        if (!missing.length) {
          add('ok', 'gh token scopes', 'repo, read:org present');
        } else {
          add('fail', 'gh token scopes', `Missing: ${missing.join(', ')}`, `Run: gh auth refresh -s ${missing.join(',')}`);
        }
      }
    } else {
      add('fail', 'gh authentication', 'Not logged in', 'Run: gh auth login');
      add('fail', 'gh token scopes', 'Skipped (not logged in)');
    }
  } else {
    add('fail', 'gh authentication', 'Skipped (gh not installed)');
    add('fail', 'gh token scopes', 'Skipped (gh not installed)');
  }

  // 5. OS notification tool
  const notif = checkNotifyTool({ platform, env });
  if (notif.ok) {
    add(notif.hint ? 'warn' : 'ok', 'Notifications', notif.tool, notif.hint || '');
  } else {
    add('warn', 'Notifications', notif.tool ? `${notif.tool} not found` : 'Unsupported OS', notif.hint || '');
  }

  // 6. Auto-start
  const auto = isAutostartInstalled({ platform, env });
  if (auto.installed) {
    add('ok', 'Auto-start', `Installed (${auto.path})`);
  } else if (auto.path) {
    add('warn', 'Auto-start', `Not installed (${auto.path})`, 'Run: pr-dashboard autostart install');
  } else {
    add('warn', 'Auto-start', `Not supported on "${platform}"`);
  }

  // 7. Config & warnings
  const { config, warnings, configFile } = loadConfig({ env, flags });
  const fileNote = fs.existsSync(configFile) ? configFile : `defaults (${configFile} not found)`;
  const summary = `port=${config.port}, poll=${config.pollSeconds}s, stale=${config.staleDays}d, notify=${config.notify}, lang=${config.lang}${config.filter ? `, filter="${config.filter}"` : ''}`;
  if (warnings.length) {
    add('warn', 'Configuration', `${fileNote} — ${summary}`, warnings.join('\n'));
  } else {
    add('ok', 'Configuration', `${fileNote} — ${summary}`);
  }

  const ok = !checks.some((c) => c.status === 'fail');
  return { ok, checks };
}

function formatDoctor({ ok, checks }) {
  const icons = { ok: '[OK]  ', warn: '[WARN]', fail: '[FAIL]' };
  const lines = [];
  for (const c of checks) {
    lines.push(`${icons[c.status]} ${c.label}: ${c.detail}`);
    if (c.hint) {
      for (const h of c.hint.split('\n')) lines.push(`       -> ${h}`);
    }
  }
  lines.push('');
  lines.push(ok ? 'All required checks passed.' : 'Some required checks failed.');
  return lines.join('\n');
}

module.exports = { parseScopes, runDoctor, formatDoctor };
