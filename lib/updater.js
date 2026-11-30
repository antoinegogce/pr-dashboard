'use strict';
// Git-based self-update checker and safe fast-forward updater (`git pull --ff-only`).
// Never overwrites uncommitted local changes and never runs destructive git operations.

const { execFile, spawnSync } = require('node:child_process');

const REMOTE_RE = /^[a-z0-9_.-]+$/i;
const DEFAULT_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

const EMPTY_UPDATE = Object.freeze({
  supported: false,
  available: false,
  behind: 0,
  dirty: false,
  branch: null,
  currentSha: null,
  remoteSha: null,
  commits: [],
  checkedAt: null,
});

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function runGit(args, { repoDir, exec = execFile, timeout = 15_000 } = {}) {
  return new Promise((resolve, reject) => {
    exec(
      'git',
      args,
      { cwd: repoDir, encoding: 'utf8', windowsHide: true, timeout },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || 'git failed').trim();
          const wrapped = new Error(detail);
          wrapped.code = err.code;
          return reject(wrapped);
        }
        resolve(String(stdout || ''));
      },
    );
  });
}

function parseLogLines(stdout) {
  return String(stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t');
      if (tab === -1) return { sha: '', subject: line.trim() };
      return { sha: line.slice(0, tab).trim(), subject: line.slice(tab + 1).trim() };
    })
    .filter((c) => c.subject);
}

async function checkForUpdate({ repoDir, exec = execFile, fetch = true } = {}) {
  try {
    const inside = (await runGit(['rev-parse', '--is-inside-work-tree'], { repoDir, exec, timeout: 5_000 })).trim();
    if (inside !== 'true') return { ...EMPTY_UPDATE };

    const upstream = (await runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { repoDir, exec, timeout: 5_000 })).trim();
    const remote = upstream.split('/')[0];
    if (!remote || !REMOTE_RE.test(remote)) return { ...EMPTY_UPDATE };

    if (fetch) {
      try {
        await runGit(['fetch', '--quiet', remote], { repoDir, exec, timeout: 15_000 });
      } catch {
        // Offline or transient network failure: fall back to last known remote tracking ref.
      }
    }

    const [countOut, statusOut, branchOut, headOut, remoteOut] = await Promise.all([
      runGit(['rev-list', '--count', 'HEAD..@{u}'], { repoDir, exec, timeout: 5_000 }),
      runGit(['status', '--porcelain'], { repoDir, exec, timeout: 5_000 }),
      runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { repoDir, exec, timeout: 5_000 }),
      runGit(['rev-parse', '--short', 'HEAD'], { repoDir, exec, timeout: 5_000 }),
      runGit(['rev-parse', '--short', '@{u}'], { repoDir, exec, timeout: 5_000 }),
    ]);

    const behind = Math.max(0, Number.parseInt(countOut.trim(), 10) || 0);
    const dirty = Boolean(statusOut.trim());
    let commits = [];
    if (behind > 0) {
      try {
        const logOut = await runGit(['log', '--format=%h%x09%s', '-n', '5', 'HEAD..@{u}'], { repoDir, exec, timeout: 5_000 });
        commits = parseLogLines(logOut);
      } catch {
        commits = [];
      }
    }

    return {
      supported: true,
      available: behind > 0,
      behind,
      dirty,
      branch: branchOut.trim() || null,
      currentSha: headOut.trim() || null,
      remoteSha: remoteOut.trim() || null,
      commits,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return { ...EMPTY_UPDATE };
  }
}

async function applyUpdate({ repoDir, exec = execFile } = {}) {
  let upstream;
  try {
    const inside = (await runGit(['rev-parse', '--is-inside-work-tree'], { repoDir, exec, timeout: 5_000 })).trim();
    if (inside !== 'true') throw httpError(400, 'PR Dashboard is not running from a git clone.');
    upstream = (await runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { repoDir, exec, timeout: 5_000 })).trim();
  } catch (e) {
    if (e.statusCode) throw e;
    throw httpError(400, 'No upstream tracking branch configured for git updates.');
  }

  const remote = upstream.split('/')[0];
  if (!remote || !REMOTE_RE.test(remote)) {
    throw httpError(400, 'Invalid upstream remote configuration.');
  }

  const statusOut = await runGit(['status', '--porcelain'], { repoDir, exec, timeout: 5_000 });
  if (statusOut.trim()) {
    throw httpError(409, 'Local uncommitted changes detected. Commit, stash, or run "git pull" manually.');
  }

  try {
    await runGit(['pull', '--ff-only'], { repoDir, exec, timeout: 30_000 });
  } catch (e) {
    throw httpError(409, `Fast-forward update failed: ${e.message}`);
  }

  const currentSha = (await runGit(['rev-parse', '--short', 'HEAD'], { repoDir, exec, timeout: 5_000 })).trim() || null;
  return { ok: true, updated: true, currentSha };
}

// Synchronous check used by `pr-dashboard doctor`.
function checkUpdateSync({ repoDir, runner = spawnSync } = {}) {
  const git = (args, timeout = 5_000) => runner('git', args, {
    cwd: repoDir,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  });
  const inside = git(['rev-parse', '--is-inside-work-tree']);
  if (inside.error || inside.status !== 0 || String(inside.stdout || '').trim() !== 'true') {
    return { ...EMPTY_UPDATE };
  }
  const upstreamRes = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  if (upstreamRes.error || upstreamRes.status !== 0) return { ...EMPTY_UPDATE };
  const upstream = String(upstreamRes.stdout || '').trim();
  const remote = upstream.split('/')[0];
  if (!remote || !REMOTE_RE.test(remote)) return { ...EMPTY_UPDATE };

  git(['fetch', '--quiet', remote], 8_000);
  const countRes = git(['rev-list', '--count', 'HEAD..@{u}']);
  const statusRes = git(['status', '--porcelain']);
  const branchRes = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const headRes = git(['rev-parse', '--short', 'HEAD']);
  const remoteRes = git(['rev-parse', '--short', '@{u}']);

  const behind = Math.max(0, Number.parseInt(String(countRes.stdout || '').trim(), 10) || 0);
  return {
    supported: true,
    available: behind > 0,
    behind,
    dirty: Boolean(String(statusRes.stdout || '').trim()),
    branch: String(branchRes.stdout || '').trim() || null,
    currentSha: String(headRes.stdout || '').trim() || null,
    remoteSha: String(remoteRes.stdout || '').trim() || null,
    commits: [],
    checkedAt: new Date().toISOString(),
  };
}

function createUpdater({
  repoDir,
  intervalMs = DEFAULT_CHECK_INTERVAL_MS,
  onUpdate = null,
  logger = console,
  exec = execFile,
} = {}) {
  let state = { ...EMPTY_UPDATE };
  let inflight = null;
  let timer = null;

  async function check() {
    if (inflight) return inflight;
    inflight = checkForUpdate({ repoDir, exec })
      .then((next) => {
        state = next;
        if (onUpdate) onUpdate(next);
        if (next.available) {
          logger.log(`[update] ${next.behind} new commit(s) available on ${next.branch || 'upstream'} (${next.currentSha} -> ${next.remoteSha})`);
        }
        return next;
      })
      .catch(() => state)
      .finally(() => { inflight = null; });
    return inflight;
  }

  async function apply() {
    const res = await applyUpdate({ repoDir, exec });
    state = { ...state, available: false, behind: 0, commits: [], currentSha: res.currentSha };
    if (onUpdate) onUpdate(state);
    return res;
  }

  function start() {
    check();
    if (intervalMs > 0) {
      timer = setInterval(check, intervalMs);
      timer.unref?.();
    }
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    getState: () => state,
    check,
    apply,
    start,
    stop,
  };
}

module.exports = {
  EMPTY_UPDATE,
  DEFAULT_CHECK_INTERVAL_MS,
  parseLogLines,
  checkForUpdate,
  applyUpdate,
  checkUpdateSync,
  createUpdater,
};
