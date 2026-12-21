'use strict';
// Environment & configuration diagnostics (`pr-dashboard doctor`).

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { loadConfig, resolveActionAi } = require('./config');
const { resolveDigestFilter } = require('./digest');
const { checkNotifyTool } = require('./notify');
const { isAutostartInstalled } = require('./autostart');
const { findExecutable, findAiCli, scanReposIndex } = require('./actions');
const { checkUpdateSync } = require('./updater');

const ORGS_QUERY = '{ viewer { organizations(first: 100) { nodes { login } } } }';

function parseScopes(authOutput) {
  const match = authOutput.match(/Token scopes:\s*(.+)/i);
  if (!match) return null;
  return match[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function parseVisibleOrgs(rawJson) {
  try {
    const parsed = JSON.parse(rawJson);
    const nodes = parsed?.data?.viewer?.organizations?.nodes;
    if (!Array.isArray(nodes)) return null;
    return nodes.map((n) => n?.login).filter(Boolean);
  } catch {
    return null;
  }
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

  // 3. gh authenticated, 4. scopes (repo, read:org), and visible organizations (SSO check)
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

      const orgsRes = spawnSync('gh', ['api', 'graphql', '-f', `query=${ORGS_QUERY}`], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15_000,
      });
      const orgs = !orgsRes.error && orgsRes.status === 0 ? parseVisibleOrgs(orgsRes.stdout) : null;
      if (orgs === null) {
        add('warn', 'Visible orgs', 'Could not list organizations via gh api graphql', 'If an SSO org is missing, authorize GitHub CLI in GitHub Settings -> Applications -> Authorized OAuth Apps.');
      } else if (orgs.length) {
        add('ok', 'Visible orgs', `${orgs.join(', ')}`, 'Missing an SSO org? Authorize GitHub CLI under GitHub Settings -> Applications -> Authorized OAuth Apps.');
      } else {
        add('warn', 'Visible orgs', 'None visible', 'If you belong to SAML SSO orgs, authorize GitHub CLI under GitHub Settings -> Applications -> Authorized OAuth Apps.');
      }
    } else {
      add('fail', 'gh authentication', 'Not logged in', 'Run: gh auth login');
      add('fail', 'gh token scopes', 'Skipped (not logged in)');
      add('warn', 'Visible orgs', 'Skipped (not logged in)');
    }
  } else {
    add('fail', 'gh authentication', 'Skipped (gh not installed)');
    add('fail', 'gh token scopes', 'Skipped (gh not installed)');
    add('warn', 'Visible orgs', 'Skipped (gh not installed)');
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
  } else if (platform === 'win32') {
    add('ok', 'Auto-start', 'Optional (manual on Windows)', 'Start with "node server.js background", or run "node server.js autostart install" for manual shortcut steps.');
  } else if (auto.path) {
    add('warn', 'Auto-start', `Not installed (${auto.path})`, 'Run: pr-dashboard autostart install');
  } else {
    add('warn', 'Auto-start', `Not supported on "${platform}"`);
  }

  // 7. Config & warnings
  const { config, warnings, configFile } = loadConfig({ env, flags });
  const actionAi = resolveActionAi(config);
  const digestScope = resolveDigestFilter(config);
  const fileNote = fs.existsSync(configFile) ? configFile : `defaults (${configFile} not found)`;
  const extras = [];
  if (config.filter) extras.push(`filter="${config.filter}"`);
  if (config.digestFilter) extras.push(`digestFilter="${config.digestFilter}"`);
  if (config.digestAi && config.digestAi !== 'off') extras.push(`digestAi=${config.digestAi}`);
  if (config.following.length) extras.push(`following=[${config.following.join(', ')}]`);
  if (config.ide) extras.push(`ide=${config.ide}`);
  if (actionAi !== 'off') extras.push(`actionAi=${actionAi}`);
  if (config.ghActions) extras.push('ghActions=true');
  const summary = `port=${config.port}, poll=${config.pollSeconds}s, stale=${config.staleDays}d, notify=${config.notify}, lang=${config.lang}${extras.length ? `, ${extras.join(', ')}` : ''}`;
  if (warnings.length) {
    add('warn', 'Configuration', `${fileNote} — ${summary}`, warnings.join('\n'));
  } else {
    add('ok', 'Configuration', `${fileNote} — ${summary}`);
  }

  // 8. Optional local IDE / AI CLI actions
  if (config.ide || actionAi !== 'off') {
    const parts = [];
    const hints = [];
    let status = 'ok';
    if (config.ide) {
      const idePath = findExecutable(config.ide, { platform, env });
      if (idePath || platform === 'darwin') {
        parts.push(`ide=${config.ide} (${idePath ? 'found' : 'macOS app fallback'})`);
      } else {
        status = 'warn';
        parts.push(`ide=${config.ide} (not found in PATH)`);
        hints.push(`Add "${config.ide}" CLI to PATH so PR Dashboard can open local repositories.`);
      }
    }
    if (actionAi !== 'off') {
      const cliPath = findAiCli(actionAi, { platform, env });
      if (cliPath) {
        parts.push(`${actionAi}=found`);
      } else {
        status = 'warn';
        parts.push(`${actionAi}=not found in PATH`);
        hints.push(actionAi === 'agent'
          ? 'Install Cursor Agent CLI so "agent" is available in PATH.'
          : 'Install Claude Code CLI so "claude" is available in PATH.');
      }
    }
    const repoIndex = scanReposIndex(config.reposDirs, config.repoPaths);
    const repoCount = repoIndex.primary.size;
    parts.push(`localRepos=${repoCount}`);
    if (repoIndex.worktreeCount > 0) parts.push(`worktrees=${repoIndex.worktreeCount}`);
    if (repoCount === 0) {
      status = 'warn';
      hints.push('Set "reposDirs" (e.g. ["~/dev"]) or "repoPaths" in config.json to match local clones.');
    }
    add(status, 'Local actions', parts.join(', '), hints.join('\n'));
  }

  // 9. Daily digest & optional AI summary CLI
  if (digestScope || (config.digestAi && config.digestAi !== 'off')) {
    const parts = [];
    const hints = [];
    let status = 'ok';
    if (digestScope) {
      parts.push(`scope="${digestScope}"`);
    } else {
      status = 'warn';
      parts.push('scope=not configured');
      hints.push('Set "digestFilter" (e.g. "org:acme") in Settings or config.json to enable Daily digest.');
    }
    if (config.digestAi && config.digestAi !== 'off') {
      const cliPath = findAiCli(config.digestAi, { platform, env });
      if (cliPath) {
        parts.push(`ai=${config.digestAi} (found)`);
      } else {
        status = 'warn';
        parts.push(`ai=${config.digestAi} (not found in PATH)`);
        hints.push(config.digestAi === 'agent'
          ? 'Install Cursor Agent CLI so "agent" is available in PATH for Daily digest AI summaries.'
          : 'Install Claude Code CLI so "claude" is available in PATH for Daily digest AI summaries.');
      }
    }
    add(status, 'Daily digest', parts.join(', '), hints.join('\n'));
  }

  // 9. Git updates check (only when running from a git clone)
  const upd = checkUpdateSync({ repoDir: path.join(__dirname, '..') });
  if (upd.supported) {
    if (upd.available) {
      const hint = upd.dirty
        ? 'Local uncommitted changes detected; commit or stash them before running "git pull".'
        : 'Run "node server.js update" or click the Update button in the dashboard header.';
      add('warn', 'Updates', `${upd.behind} new commit(s) available (${upd.branch} ${upd.currentSha} -> ${upd.remoteSha})`, hint);
    } else {
      add('ok', 'Updates', `Up to date (${upd.branch} @ ${upd.currentSha})`);
    }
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

module.exports = { ORGS_QUERY, parseScopes, parseVisibleOrgs, runDoctor, formatDoctor };
