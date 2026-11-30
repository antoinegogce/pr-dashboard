'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  parseLogLines,
  checkForUpdate,
  applyUpdate,
  checkUpdateSync,
  createUpdater,
} = require('../lib/updater');

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function makeGitFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-upd-'));
  const remoteDir = path.join(root, 'origin.git');
  const seedDir = path.join(root, 'seed');
  const cloneDir = path.join(root, 'clone');

  fs.mkdirSync(remoteDir);
  git(['init', '--bare', '-b', 'main'], remoteDir);

  fs.mkdirSync(seedDir);
  git(['init', '-b', 'main'], seedDir);
  git(['config', 'user.email', 'dev@example.com'], seedDir);
  git(['config', 'user.name', 'Test Dev'], seedDir);
  fs.writeFileSync(path.join(seedDir, 'README.md'), 'v1\n', 'utf8');
  git(['add', 'README.md'], seedDir);
  git(['commit', '-m', 'Initial commit'], seedDir);
  git(['remote', 'add', 'origin', remoteDir], seedDir);
  git(['push', '-u', 'origin', 'main'], seedDir);

  git(['clone', remoteDir, cloneDir], root);
  git(['config', 'user.email', 'dev@example.com'], cloneDir);
  git(['config', 'user.name', 'Test Dev'], cloneDir);

  const pushRemoteCommit = (file, content, msg) => {
    fs.writeFileSync(path.join(seedDir, file), content, 'utf8');
    git(['add', file], seedDir);
    git(['commit', '-m', msg], seedDir);
    git(['push', 'origin', 'main'], seedDir);
  };

  return {
    root,
    cloneDir,
    pushRemoteCommit,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

describe('updater', () => {
  it('parses tab-delimited git log lines', () => {
    assert.deepEqual(
      parseLogLines('a1b2c3d\tAdd feature\ne4f5g6h\tFix bug\n'),
      [
        { sha: 'a1b2c3d', subject: 'Add feature' },
        { sha: 'e4f5g6h', subject: 'Fix bug' },
      ],
    );
  });

  it('returns supported=false outside a git work tree', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-nogit-'));
    try {
      const info = await checkForUpdate({ repoDir: dir });
      assert.equal(info.supported, false);
      assert.equal(info.available, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects upstream commits, blocks pull when dirty, and fast-forwards when clean', async () => {
    const fx = makeGitFixture();
    try {
      const initial = await checkForUpdate({ repoDir: fx.cloneDir });
      assert.equal(initial.supported, true);
      assert.equal(initial.available, false);
      assert.equal(initial.behind, 0);
      assert.equal(initial.dirty, false);
      assert.equal(initial.branch, 'main');

      fx.pushRemoteCommit('a.txt', 'hello\n', 'Add greeting file');
      fx.pushRemoteCommit('b.txt', 'world\n', 'Add second file');

      const pending = await checkForUpdate({ repoDir: fx.cloneDir });
      assert.equal(pending.supported, true);
      assert.equal(pending.available, true);
      assert.equal(pending.behind, 2);
      assert.equal(pending.dirty, false);
      assert.equal(pending.commits.length, 2);
      assert.equal(pending.commits[0].subject, 'Add second file');

      // Synchronous doctor check sees the same 2 commits
      const syncInfo = checkUpdateSync({ repoDir: fx.cloneDir });
      assert.equal(syncInfo.supported, true);
      assert.equal(syncInfo.behind, 2);

      // Dirty working tree must reject applyUpdate with 409
      const localScratch = path.join(fx.cloneDir, 'scratch.txt');
      fs.writeFileSync(localScratch, 'wip\n', 'utf8');
      const dirtyCheck = await checkForUpdate({ repoDir: fx.cloneDir });
      assert.equal(dirtyCheck.dirty, true);
      await assert.rejects(
        () => applyUpdate({ repoDir: fx.cloneDir }),
        (err) => err.statusCode === 409,
      );

      // Clean up scratch file -> applyUpdate succeeds with fast-forward pull
      fs.unlinkSync(localScratch);
      const res = await applyUpdate({ repoDir: fx.cloneDir });
      assert.equal(res.ok, true);
      assert.equal(res.updated, true);
      assert.equal(fs.readFileSync(path.join(fx.cloneDir, 'b.txt'), 'utf8').trim(), 'world');

      const after = await checkForUpdate({ repoDir: fx.cloneDir });
      assert.equal(after.available, false);
      assert.equal(after.behind, 0);
    } finally {
      fx.cleanup();
    }
  });

  it('notifies onUpdate when createUpdater checks and applies updates', async () => {
    const fx = makeGitFixture();
    try {
      fx.pushRemoteCommit('c.txt', 'data\n', 'Add data file');
      const seen = [];
      const updater = createUpdater({
        repoDir: fx.cloneDir,
        intervalMs: 0,
        onUpdate: (s) => seen.push(s),
        logger: { log() {}, error() {} },
      });

      const checked = await updater.check();
      assert.equal(checked.available, true);
      assert.equal(checked.behind, 1);
      assert.equal(seen.length, 1);

      await updater.apply();
      assert.equal(updater.getState().available, false);
      assert.equal(updater.getState().behind, 0);
      assert.equal(seen.length, 2);
      updater.stop();
    } finally {
      fx.cleanup();
    }
  });
});
