'use strict';
// Opt-in local actions: resolve local git clones, open PR repositories in an allowlisted IDE,
// and launch an interactive Claude Code session for PR review or fixes.
// All commands use explicit allowlists and argument arrays (never interpolating PR titles or
// arbitrary strings into a shell).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { DATA_DIR, resolveActionAi } = require('./config');

const GH_ACTIONS = new Set(['gh-rerun-ci', 'gh-update-branch', 'gh-ready', 'gh-draft']);
const GHA_RUN_ID_RE = /\/actions\/runs\/(\d+)(?:\/|$|\?)/;
const MAX_RERUN_RUNS = 5;

const IDE_SPECS = {
  // VS Code family: without --new-window, recent Cursor versions hand the folder to an already open
  // window (such as its Agents window) and nothing visible opens.
  cursor: { label: 'Cursor', macApp: 'Cursor', args: ['--new-window'] },
  code: { label: 'VS Code', macApp: 'Visual Studio Code', args: ['--new-window'] },
  'code-insiders': { label: 'VS Code Insiders', macApp: 'Visual Studio Code - Insiders', args: ['--new-window'] },
  idea: { label: 'IntelliJ IDEA', macApp: 'IntelliJ IDEA' },
  idea64: { label: 'IntelliJ IDEA', macApp: 'IntelliJ IDEA' },
  webstorm: { label: 'WebStorm', macApp: 'WebStorm' },
  pycharm: { label: 'PyCharm', macApp: 'PyCharm' },
  goland: { label: 'GoLand', macApp: 'GoLand' },
  rider: { label: 'Rider', macApp: 'Rider' },
  rubymine: { label: 'RubyMine', macApp: 'RubyMine' },
  phpstorm: { label: 'PhpStorm', macApp: 'PhpStorm' },
  clion: { label: 'CLion', macApp: 'CLion' },
  zed: { label: 'Zed', macApp: 'Zed' },
  subl: { label: 'Sublime Text', macApp: 'Sublime Text' },
};

const ALLOWED_IDES = Object.keys(IDE_SPECS);
const REPO_RE = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i;
const BRANCH_RE = /^[^\x00-\x1f\x7f\s~^:?*\\[\]]+$/;
const LINUX_TERMINALS = [
  { bin: 'x-terminal-emulator', args: (script) => ['-e', 'sh', script] },
  { bin: 'gnome-terminal', args: (script) => ['--', 'sh', script] },
  { bin: 'konsole', args: (script) => ['-e', 'sh', script] },
  { bin: 'xfce4-terminal', args: (script) => ['-x', 'sh', script] },
  { bin: 'alacritty', args: (script) => ['-e', 'sh', script] },
  { bin: 'kitty', args: (script) => ['sh', script] },
  { bin: 'xterm', args: (script) => ['-e', 'sh', script] },
];

function expandHome(p, homeDir = os.homedir()) {
  if (typeof p !== 'string') return '';
  const trimmed = p.trim();
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

// Parse "owner/repo" from common GitHub remote URLs (HTTPS, SSH, ssh://).
function parseGitHubRepoFromRemote(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  const m = trimmed.match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i);
  if (!m) return null;
  const repo = m[1];
  return REPO_RE.test(repo) ? repo.toLowerCase() : null;
}

function readGitHeadBranch(gitDir) {
  try {
    const headPath = path.join(gitDir, 'HEAD');
    if (!fs.existsSync(headPath)) return null;
    const content = fs.readFileSync(headPath, 'utf8').trim();
    const m = content.match(/^ref:\s*refs\/heads\/(.+)$/);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function readGitInfo(repoDir) {
  const gitEntry = path.join(repoDir, '.git');
  if (!fs.existsSync(gitEntry)) return { remotes: [], branch: null, isWorktree: false };
  let gitDir = gitEntry;
  let configPath = path.join(gitEntry, 'config');
  let isWorktree = false;
  try {
    const stat = fs.statSync(gitEntry);
    if (stat.isFile()) {
      // Git worktree or submodule: ".git" file points to actual gitdir
      isWorktree = true;
      const content = fs.readFileSync(gitEntry, 'utf8');
      const m = content.match(/^gitdir:\s*(.+)$/m);
      if (!m) return { remotes: [], branch: null, isWorktree: true };
      gitDir = path.resolve(repoDir, m[1].trim());
      configPath = path.join(gitDir, 'config');
      if (!fs.existsSync(configPath)) {
        // Worktree points to <common>/worktrees/<name>; config lives in common gitdir
        configPath = path.resolve(gitDir, '..', '..', 'config');
      }
    }
    if (!fs.existsSync(configPath)) return { remotes: [], branch: null, isWorktree };
    const cfg = fs.readFileSync(configPath, 'utf8');
    const remotes = [];
    for (const line of cfg.split(/\r?\n/)) {
      const m = line.match(/^\s*url\s*=\s*(.+)\s*$/);
      if (!m) continue;
      const parsed = parseGitHubRepoFromRemote(m[1]);
      if (parsed) remotes.push(parsed);
    }
    const branch = remotes.length ? readGitHeadBranch(gitDir) : null;
    return { remotes, branch, isWorktree };
  } catch {
    return { remotes: [], branch: null, isWorktree };
  }
}

function readGitRemotes(repoDir) {
  return readGitInfo(repoDir).remotes;
}

function scanReposIndex(reposDirs = [], repoPaths = {}, { maxDepth = 2, homeDir = os.homedir() } = {}) {
  const primary = new Map();
  const primaryMeta = new Map();
  const entries = new Map();
  const worktreeDirs = new Set();

  function record(repo, dir, { branch = null, isWorktree = false, explicit = false } = {}) {
    const key = repo.toLowerCase();
    if (!entries.has(key)) entries.set(key, []);
    const list = entries.get(key);
    if (!list.some((e) => e.dir === dir)) {
      list.push({ dir, branch, isWorktree, explicit });
    }
    if (isWorktree) worktreeDirs.add(dir);

    const existing = primaryMeta.get(key);
    if (explicit || !existing || (!existing.explicit && existing.isWorktree && !isWorktree)) {
      primary.set(key, dir);
      primaryMeta.set(key, { explicit, isWorktree });
    }
  }

  // Explicit repoPaths mappings always take precedence for primary resolution.
  for (const [repo, rawDir] of Object.entries(repoPaths || {})) {
    if (!REPO_RE.test(repo)) continue;
    const abs = path.resolve(expandHome(rawDir, homeDir));
    if (fs.existsSync(abs)) {
      const info = readGitInfo(abs);
      record(repo, abs, { branch: info.branch, isWorktree: info.isWorktree, explicit: true });
    }
  }

  function walk(dir, depth) {
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of items) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      const info = readGitInfo(full);
      if (info.remotes.length) {
        for (const r of info.remotes) {
          record(r, full, { branch: info.branch, isWorktree: info.isWorktree, explicit: false });
        }
        continue; // Do not recurse inside a git repo
      }
      if (depth < maxDepth) walk(full, depth + 1);
    }
  }

  for (const raw of reposDirs || []) {
    const abs = path.resolve(expandHome(raw, homeDir));
    if (!fs.existsSync(abs)) continue;
    const selfInfo = readGitInfo(abs);
    if (selfInfo.remotes.length) {
      for (const r of selfInfo.remotes) {
        record(r, abs, { branch: selfInfo.branch, isWorktree: selfInfo.isWorktree, explicit: false });
      }
    } else {
      walk(abs, 1);
    }
  }

  return { primary, entries, worktreeCount: worktreeDirs.size };
}

function scanReposDirs(reposDirs = [], repoPaths = {}, opts = {}) {
  return scanReposIndex(reposDirs, repoPaths, opts).primary;
}

function createRepoResolver(config, { ttlMs = 60_000, now = Date.now } = {}) {
  let cache = null;
  let cachedAt = 0;

  function ensureFresh(force = false) {
    const t = now();
    if (!force && cache && t - cachedAt < ttlMs) return cache;
    cache = scanReposIndex(config.reposDirs, config.repoPaths);
    cachedAt = t;
    return cache;
  }

  function pick(index, key, branch) {
    const list = index.entries.get(key) || [];
    if (branch) {
      const match = list.find((e) => e.branch === branch && fs.existsSync(e.dir));
      if (match) return match.dir;
    }
    const main = index.primary.get(key) || null;
    return main && fs.existsSync(main) ? main : null;
  }

  return {
    resolve(repo, branch = null) {
      if (!repo) return null;
      const key = String(repo).toLowerCase();
      const hasConfig = Boolean((config.reposDirs && config.reposDirs.length) || Object.keys(config.repoPaths || {}).length);
      let index = ensureFresh(false);
      let found = pick(index, key, branch);
      if (hasConfig && (!found || (branch && !index.entries.get(key)?.some((e) => e.branch === branch)))) {
        index = ensureFresh(true);
        found = pick(index, key, branch);
      }
      return found;
    },
    listAvailable(repos) {
      const { primary } = ensureFresh(false);
      const out = [];
      for (const r of repos) {
        if (r && primary.has(String(r).toLowerCase())) out.push(r);
      }
      return [...new Set(out)];
    },
    count() {
      return ensureFresh(false).primary.size;
    },
    worktreeCount() {
      return ensureFresh(false).worktreeCount;
    },
    invalidate() {
      cache = null;
      cachedAt = 0;
    },
  };
}

function findExecutable(name, { platform = process.platform, env = process.env } = {}) {
  const pathEnv = env.PATH || env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32'
    ? ['.exe', '.cmd', '.bat', '']
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, name.endsWith(ext) ? name : `${name}${ext}`);
      try {
        const stat = fs.statSync(candidate);
        if (stat.isFile()) return candidate;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function findPs1Executable(name, env = process.env) {
  const pathEnv = env.PATH || env.Path || '';
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, `${name}.ps1`);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

function findAiCli(provider, { platform = process.platform, env = process.env, finder = findExecutable } = {}) {
  if (provider === 'claude') {
    return finder('claude', { platform, env });
  }
  if (provider === 'agent') {
    return finder('agent', { platform, env })
      || (platform === 'win32' && finder === findExecutable ? findPs1Executable('agent', env) : null);
  }
  return null;
}

function posixQuote(str) {
  return `'${String(str).replace(/'/g, "'\\''")}'`;
}

function psSingleQuote(str) {
  return `'${String(str).replace(/'/g, "''")}'`;
}

function psEncodedCommand(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

// Build a structured prompt for Claude Code using only validated PR metadata (no untrusted PR title).
function buildClaudePrompt(action, pr, { hasLocalRepo = false } = {}) {
  if (!pr || !REPO_RE.test(pr.repo || '') || !Number.isInteger(pr.number) || pr.number <= 0) {
    throw new Error('Invalid PR metadata');
  }
  const ref = `${pr.repo}#${pr.number}`;
  const branch = pr.branch && BRANCH_RE.test(pr.branch) ? pr.branch : null;

  if (action === 'claude-review') {
    const lines = [
      `Review GitHub Pull Request ${ref} (${pr.url}).`,
      branch ? `Branch: ${branch}.` : null,
      hasLocalRepo
        ? `You are in the local repository clone. Run \`gh pr view ${pr.number} --repo ${pr.repo}\` and \`gh pr diff ${pr.number} --repo ${pr.repo}\` to inspect the PR, check for bugs, regressions, edge cases, and security issues, and give me a concise review summary.`
        : `Run \`gh pr view ${pr.number} --repo ${pr.repo}\` and \`gh pr diff ${pr.number} --repo ${pr.repo}\` to inspect the PR, check for bugs, regressions, edge cases, and security issues, and give me a concise review summary.`,
      'Do not post comments or submit a review on GitHub without asking me first.',
    ].filter(Boolean);
    return lines.join('\n');
  }

  if (action === 'claude-fix') {
    const issues = [];
    if (pr.ci === 'FAILURE' || pr.ci === 'ERROR') {
      const jobs = (pr.failedChecks || [])
        .map((c) => String(c.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 5);
      issues.push(jobs.length ? `failing CI checks (${jobs.join(', ')})` : 'failing CI checks');
    }
    if (pr.reviewDecision === 'CHANGES_REQUESTED') issues.push('changes requested in review');
    if (pr.unresolved > 0) issues.push(`${pr.unresolved} unresolved review thread(s)`);
    if (pr.mergeable === 'CONFLICTING') issues.push('merge conflicts with base branch');
    if (pr.mergeState === 'BEHIND') issues.push('branch is behind base branch');

    const lines = [
      `Help me fix GitHub Pull Request ${ref} (${pr.url}).`,
      branch ? `PR branch: ${branch}.` : null,
      issues.length ? `Detected blockers: ${issues.join('; ')}.` : null,
      `Inspect the PR with \`gh pr view ${pr.number} --repo ${pr.repo}\`, \`gh pr checks ${pr.number} --repo ${pr.repo}\`, and \`git status\` first.`,
      branch ? `Before editing files, check whether we are on branch \`${branch}\` (and ask before switching branches or discarding uncommitted work).` : null,
      'Propose a fix plan and ask before committing or pushing.',
    ].filter(Boolean);
    return lines.join('\n');
  }

  throw new Error(`Unsupported Claude action: ${action}`);
}

function buildIdeCommand(ide, repoDir, { platform = process.platform, env = process.env, finder = findExecutable } = {}) {
  const spec = IDE_SPECS[ide];
  if (!spec) throw new Error(`Unsupported IDE: ${ide}`);

  const ideArgs = [...(spec.args || []), repoDir];
  const resolved = finder(ide, { platform, env });
  if (resolved) {
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(resolved)) {
      const ps = `& ${psSingleQuote(resolved)} ${ideArgs.map(psSingleQuote).join(' ')}`;
      return {
        command: 'powershell.exe',
        args: ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', psEncodedCommand(ps)],
        // Not detached: a console-less (DETACHED_PROCESS) launcher exits 0 without opening any
        // window for Cursor's cursor.cmd. The IDE detaches itself, and the child is unref'd.
        options: { detached: false, stdio: 'ignore', windowsHide: true },
      };
    }
    return {
      command: resolved,
      args: ideArgs,
      options: { detached: true, stdio: 'ignore', windowsHide: true },
    };
  }

  if (platform === 'darwin' && spec.macApp) {
    return {
      command: 'open',
      args: ['-a', spec.macApp, repoDir],
      options: { detached: true, stdio: 'ignore' },
    };
  }

  throw new Error(`IDE "${ide}" was not found in PATH`);
}

const ALLOWED_AI_PROVIDERS = new Set(['claude', 'agent']);

function writePromptFiles(prompt, cwd, { provider = 'claude', platform = process.platform, dataDir = DATA_DIR, id = `${Date.now()}-${process.pid}` } = {}) {
  if (!ALLOWED_AI_PROVIDERS.has(provider)) {
    throw new Error(`Unsupported AI CLI provider: ${provider}`);
  }
  const promptsDir = path.join(dataDir, 'prompts');
  fs.mkdirSync(promptsDir, { recursive: true, mode: 0o700 });

  // Prune old prompt files (keep only the last 20)
  try {
    const existing = fs.readdirSync(promptsDir).sort();
    for (const old of existing.slice(0, Math.max(0, existing.length - 20))) {
      try { fs.unlinkSync(path.join(promptsDir, old)); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }

  const promptFile = path.join(promptsDir, `prompt-${id}.txt`);
  fs.writeFileSync(promptFile, prompt, { encoding: 'utf8', mode: 0o600 });

  if (platform === 'win32') {
    return { promptFile, scriptFile: null };
  }

  const ext = platform === 'darwin' ? 'command' : 'sh';
  const scriptFile = path.join(promptsDir, `run-${id}.${ext}`);
  const script = [
    '#!/bin/sh',
    `cd -- ${posixQuote(cwd)} || exit 1`,
    `PROMPT_TEXT=$(cat -- ${posixQuote(promptFile)})`,
    `exec ${provider} "$PROMPT_TEXT"`,
    '',
  ].join('\n');
  fs.writeFileSync(scriptFile, script, { encoding: 'utf8', mode: 0o700 });
  return { promptFile, scriptFile };
}

function buildAiTerminalCommand({ provider = 'claude', cwd, promptFile, scriptFile, platform = process.platform, env = process.env, finder = findExecutable }) {
  if (!ALLOWED_AI_PROVIDERS.has(provider)) {
    throw new Error(`Unsupported AI CLI provider: ${provider}`);
  }
  const cliBin = findAiCli(provider, { platform, env, finder });
  if (!cliBin) {
    const label = provider === 'agent' ? 'Cursor Agent CLI ("agent")' : 'Claude Code CLI ("claude")';
    throw new Error(`${label} was not found in PATH`);
  }

  if (platform === 'win32') {
    const psCmd = `& ${psSingleQuote(cliBin)} (Get-Content -Raw -Encoding UTF8 -LiteralPath ${psSingleQuote(promptFile)})`;
    const encoded = psEncodedCommand(psCmd);
    const psArgs = /\.ps1$/i.test(cliBin)
      ? ['powershell.exe', '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]
      : ['powershell.exe', '-NoExit', '-NoProfile', '-EncodedCommand', encoded];
    const wt = finder('wt', { platform, env });
    if (wt) {
      return {
        command: wt,
        args: ['-d', cwd, ...psArgs],
        options: { cwd, env, detached: true, stdio: 'ignore' },
      };
    }
    return {
      command: 'cmd.exe',
      args: ['/c', 'start', '""', ...psArgs],
      options: { cwd, env, detached: true, stdio: 'ignore', windowsHide: true },
    };
  }

  if (platform === 'darwin') {
    return {
      command: 'open',
      args: ['-a', 'Terminal', scriptFile],
      options: { detached: true, stdio: 'ignore' },
    };
  }

  for (const term of LINUX_TERMINALS) {
    const bin = finder(term.bin, { platform, env });
    if (bin) {
      return {
        command: bin,
        args: term.args(scriptFile),
        options: { cwd, detached: true, stdio: 'ignore' },
      };
    }
  }
  const label = provider === 'agent' ? 'Cursor Agent' : 'Claude Code';
  throw new Error(`No supported terminal emulator found in PATH to launch ${label}`);
}

function buildClaudeTerminalCommand(opts) {
  return buildAiTerminalCommand({ ...opts, provider: 'claude' });
}

function spawnDetached(spec, spawner = spawn) {
  const child = spawner(spec.command, spec.args, spec.options);
  child.on?.('error', () => {});
  child.unref?.();
}

function extractFailedRunIds(failedChecks = []) {
  const ids = [];
  const seen = new Set();
  for (const check of failedChecks || []) {
    const url = typeof check?.url === 'string' ? check.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const m = url.match(GHA_RUN_ID_RE);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    ids.push(m[1]);
    if (ids.length >= MAX_RERUN_RUNS) break;
  }
  return ids;
}

function runGhCli(args, { exec = execFile, timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    exec(
      'gh',
      args,
      { encoding: 'utf8', windowsHide: true, timeout },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || 'gh command failed').trim();
          const wrapped = new Error(err.code === 'ENOENT' ? 'GitHub CLI (gh) was not found in PATH' : detail);
          wrapped.statusCode = 400;
          return reject(wrapped);
        }
        resolve(String(stdout || '').trim());
      },
    );
  });
}

async function runGitHubAction({ action, pr, config, exec = execFile }) {
  if (!config?.ghActions) {
    const err = new Error('GitHub quick actions are not enabled (enable "ghActions" in Settings or config.json)');
    err.statusCode = 400;
    throw err;
  }
  if (!pr || !REPO_RE.test(pr.repo || '') || !Number.isInteger(pr.number) || pr.number <= 0) {
    const err = new Error('Invalid PR metadata');
    err.statusCode = 400;
    throw err;
  }

  if (action === 'gh-rerun-ci') {
    const runIds = extractFailedRunIds(pr.failedChecks);
    if (!runIds.length) {
      const err = new Error('No GitHub Actions failed run found for this PR');
      err.statusCode = 400;
      throw err;
    }
    const results = await Promise.allSettled(
      runIds.map((id) => runGhCli(['run', 'rerun', id, '--failed', '--repo', pr.repo], { exec })),
    );
    const rerunIds = runIds.filter((_, i) => results[i].status === 'fulfilled');
    if (!rerunIds.length) {
      const firstErr = results.find((r) => r.status === 'rejected')?.reason;
      const err = new Error(firstErr?.message || 'Failed to rerun GitHub Actions checks');
      err.statusCode = 400;
      throw err;
    }
    return { ok: true, action, repo: pr.repo, number: pr.number, rerunIds };
  }

  if (action === 'gh-update-branch') {
    await runGhCli(['pr', 'update-branch', String(pr.number), '--repo', pr.repo], { exec });
    return { ok: true, action, repo: pr.repo, number: pr.number };
  }

  if (action === 'gh-ready') {
    await runGhCli(['pr', 'ready', String(pr.number), '--repo', pr.repo], { exec });
    return { ok: true, action, repo: pr.repo, number: pr.number };
  }

  if (action === 'gh-draft') {
    await runGhCli(['pr', 'ready', String(pr.number), '--undo', '--repo', pr.repo], { exec });
    return { ok: true, action, repo: pr.repo, number: pr.number };
  }

  const err = new Error(`Unsupported GitHub action "${action}"`);
  err.statusCode = 400;
  throw err;
}

function launchAction({ action, pr, config, resolver, spawner = spawn, exec = execFile, finder = findExecutable, platform = process.platform, env = process.env, dataDir = DATA_DIR }) {
  if (GH_ACTIONS.has(action)) {
    return runGitHubAction({ action, pr, config, exec });
  }
  if (action === 'open-ide') {
    if (!config.ide) {
      const err = new Error('IDE integration is not enabled (set "ide" in ~/.pr-dashboard/config.json)');
      err.statusCode = 400;
      throw err;
    }
    const repoDir = resolver.resolve(pr.repo, pr.branch);
    if (!repoDir) {
      const err = new Error(`Local clone for ${pr.repo} was not found (configure "reposDirs" or "repoPaths")`);
      err.statusCode = 400;
      throw err;
    }
    const cmd = buildIdeCommand(config.ide, repoDir, { platform, env, finder });
    spawnDetached(cmd, spawner);
    return { ok: true, action, ide: config.ide, repo: pr.repo };
  }

  if (action === 'claude-review' || action === 'claude-fix') {
    const provider = resolveActionAi(config);
    if (provider === 'off') {
      const err = new Error('AI CLI integration is not enabled (set "actionAi" or "claude" in ~/.pr-dashboard/config.json)');
      err.statusCode = 400;
      throw err;
    }
    const repoDir = resolver.resolve(pr.repo, pr.branch);
    if (action === 'claude-fix' && !repoDir) {
      const err = new Error(`Local clone for ${pr.repo} is required for fix (configure "reposDirs" or "repoPaths")`);
      err.statusCode = 400;
      throw err;
    }
    const cwd = repoDir || os.homedir();
    const prompt = buildClaudePrompt(action, pr, { hasLocalRepo: Boolean(repoDir) });
    const { promptFile, scriptFile } = writePromptFiles(prompt, cwd, { provider, platform, dataDir });
    const cmd = buildAiTerminalCommand({ provider, cwd, promptFile, scriptFile, platform, env, finder });
    spawnDetached(cmd, spawner);
    return { ok: true, action, provider, repo: pr.repo, number: pr.number };
  }

  const err = new Error(`Unsupported action "${action}"`);
  err.statusCode = 400;
  throw err;
}

module.exports = {
  IDE_SPECS,
  ALLOWED_IDES,
  GH_ACTIONS,
  expandHome,
  parseGitHubRepoFromRemote,
  readGitHeadBranch,
  readGitInfo,
  readGitRemotes,
  scanReposIndex,
  scanReposDirs,
  createRepoResolver,
  findExecutable,
  findPs1Executable,
  findAiCli,
  extractFailedRunIds,
  buildClaudePrompt,
  buildIdeCommand,
  buildAiTerminalCommand,
  buildClaudeTerminalCommand,
  runGitHubAction,
  launchAction,
};
