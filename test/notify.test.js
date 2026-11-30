'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  notificationCommands,
  buildNotificationItems,
  createNotifier,
  TOAST_SCRIPT,
  OSASCRIPT,
} = require('../lib/notify');

const sampleItems = [
  {
    url: 'https://example.com/acme/web-app/pull/42?a=1&b=2',
    title: 'Ready to merge <script>"$(rm -rf /)"',
    body: "web-app#42 · Fix O'Connor's parser & cache",
  },
];

describe('notificationCommands', () => {
  it('returns empty list when items are empty or platform is unsupported', () => {
    assert.deepEqual(notificationCommands('win32', []), []);
    assert.deepEqual(notificationCommands('sunos', sampleItems), []);
  });

  it('builds PowerShell stdin + env command on Windows without interpolating text into script', () => {
    const cmds = notificationCommands('win32', sampleItems);
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].cmd, 'powershell.exe');
    assert.deepEqual(cmds[0].args, ['-NoProfile', '-NonInteractive', '-Command', '-']);
    assert.equal(cmds[0].stdin, TOAST_SCRIPT);
    assert.ok(!cmds[0].stdin.includes('rm -rf'));
    assert.ok(cmds[0].stdin.includes('[Security.SecurityElement]::Escape'));
    assert.deepEqual(JSON.parse(cmds[0].env.PRD_TOASTS), sampleItems);
  });

  it('uses terminal-notifier with -open URL on macOS when available', () => {
    const cmds = notificationCommands('darwin', sampleItems, { hasTerminalNotifier: true });
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].cmd, 'terminal-notifier');
    assert.deepEqual(cmds[0].args, [
      '-title', sampleItems[0].title,
      '-message', sampleItems[0].body,
      '-open', sampleItems[0].url,
    ]);
  });

  it('falls back to osascript on macOS passing texts in argv without interpolation', () => {
    const cmds = notificationCommands('darwin', sampleItems, { hasTerminalNotifier: false });
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].cmd, 'osascript');
    assert.deepEqual(cmds[0].args, [
      '-e', OSASCRIPT,
      '--', sampleItems[0].title, sampleItems[0].body,
    ]);
    assert.ok(!cmds[0].args[1].includes('rm -rf'));
    assert.ok(!cmds[0].args[1].includes("O'Connor"));
  });

  it('uses notify-send on Linux', () => {
    const cmds = notificationCommands('linux', sampleItems);
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].cmd, 'notify-send');
    assert.deepEqual(cmds[0].args, ['-a', 'PR Dashboard', '--', sampleItems[0].title, sampleItems[0].body]);
  });

  it('strips non-http(s) URLs and escapes leading -/[ for terminal-notifier', () => {
    const hostile = [{
      url: 'file:///C:/Windows/System32/calc.exe',
      title: '[WIP] Check failed',
      body: '-dash prefix',
    }];

    const winCmds = notificationCommands('win32', hostile);
    assert.equal(JSON.parse(winCmds[0].env.PRD_TOASTS)[0].url, '');

    const macCmds = notificationCommands('darwin', hostile, { hasTerminalNotifier: true });
    assert.deepEqual(macCmds[0].args, ['-title', '\\[WIP] Check failed', '-message', '\\-dash prefix']);
    assert.ok(!macCmds[0].args.includes('-open'));
  });
});

describe('buildNotificationItems', () => {
  it('filters out muted events and summarizes batches of more than 4', () => {
    const makeEv = (n, extra = {}) => ({
      url: `https://example.com/acme/web-app/pull/${n}`,
      repo: 'acme/web-app',
      number: n,
      title: `PR ${n}`,
      message: `Event ${n}`,
      ...extra,
    });

    const filtered = buildNotificationItems([
      makeEv(1, { link: 'https://example.com/logs/1' }),
      makeEv(2, { notify: false }),
    ], { dashboardUrl: 'http://localhost:4747/', lang: 'en' });
    assert.deepEqual(filtered, [{
      url: 'https://example.com/logs/1',
      title: 'Event 1',
      body: 'web-app#1 · PR 1',
    }]);

    const many = [1, 2, 3, 4, 5].map((n) => makeEv(n));
    const summarized = buildNotificationItems(many, { dashboardUrl: 'http://localhost:4747/', lang: 'fr' });
    assert.deepEqual(summarized, [{
      url: 'http://localhost:4747/',
      title: '5 changements sur tes PR',
      body: 'Ouvre le dashboard pour le détail',
    }]);
  });
});

describe('createNotifier missing-tool handling', () => {
  it('does not crash when tool is missing and logs the warning only once', async () => {
    const errors = [];
    let spawns = 0;
    const fakeSpawn = () => {
      spawns += 1;
      const ee = new EventEmitter();
      ee.stderr = new EventEmitter();
      process.nextTick(() => ee.emit('error', Object.assign(new Error('ENOENT'), { code: 'ENOENT' })));
      return ee;
    };

    const notifier = createNotifier({
      platform: 'linux',
      spawnFn: fakeSpawn,
      logger: { error: (m) => errors.push(m) },
    });

    const first = await notifier.send([{ url: 'https://example.com', title: 'A', body: 'B' }]);
    const second = await notifier.send([{ url: 'https://example.com', title: 'C', body: 'D' }]);

    assert.deepEqual(first, [false]);
    assert.deepEqual(second, [false]);
    assert.equal(spawns, 1);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('notify-send'));
  });
});
