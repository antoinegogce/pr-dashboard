'use strict';
// Cross-platform desktop notifications (Windows PowerShell toast, macOS terminal-notifier
// or osascript, Linux notify-send). Builds commands via a pure function for easy testing.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { strings } = require('./i18n');

// PowerShell toast script sent over stdin (no .ps1 file, avoids execution policy issues).
// Notification content is passed via PRD_TOASTS env var and XML-escaped to prevent injection.
const TOAST_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  '[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]',
  '[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]',
  '$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe")',
  '$items = $env:PRD_TOASTS | ConvertFrom-Json',
  'foreach ($i in $items) { $attrs = if ($i.url) { \' activationType="protocol" launch="\' + [Security.SecurityElement]::Escape($i.url) + \'"\' } else { \'\' }; $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; $xml.LoadXml(\'<toast\' + $attrs + \'><visual><binding template="ToastGeneric"><text>\' + [Security.SecurityElement]::Escape($i.title) + \'</text><text>\' + [Security.SecurityElement]::Escape($i.body) + \'</text></binding></visual></toast>\'); $notifier.Show((New-Object Windows.UI.Notifications.ToastNotification $xml)) }',
  '',
].join('\r\n');

// Constant AppleScript receiving title and body via argv (never string-interpolated).
const OSASCRIPT = 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run';

function safeHttpUrl(u) {
  if (typeof u !== 'string') return '';
  try {
    const parsed = new URL(u.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

// Escape leading '-' or '[' so terminal-notifier (NSUserDefaults) does not treat text as a flag/array.
const escapeTerminalNotifierText = (s) => (/^[-[]/.test(s) ? `\\${s}` : s);

function findInPath(cmd, { env = process.env, platform = process.platform } = {}) {
  const pathVal = env.PATH || env.Path || '';
  if (!pathVal) return null;
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = pathVal.split(sep).filter(Boolean);
  const exts = platform === 'win32'
    ? (path.extname(cmd) ? [''] : (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean))
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, cmd + ext);
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile()) continue;
        if (platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        // Keep searching PATH
      }
    }
  }
  return null;
}

// Pure function returning the OS commands to execute for a batch of notification items.
// Each item has { title, body, url? }.
function notificationCommands(platform, items, { hasTerminalNotifier = false } = {}) {
  if (!Array.isArray(items) || !items.length) return [];
  const normalized = items.map((i) => ({
    url: safeHttpUrl(i.url),
    title: String(i.title || ''),
    body: String(i.body || ''),
  }));

  if (platform === 'win32') {
    return [{
      cmd: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', '-'],
      stdin: TOAST_SCRIPT,
      env: { PRD_TOASTS: JSON.stringify(normalized) },
    }];
  }

  if (platform === 'darwin') {
    if (hasTerminalNotifier) {
      return normalized.map((i) => {
        const args = ['-title', escapeTerminalNotifierText(i.title), '-message', escapeTerminalNotifierText(i.body)];
        if (i.url) args.push('-open', i.url);
        return { cmd: 'terminal-notifier', args };
      });
    }
    return normalized.map((i) => ({
      cmd: 'osascript',
      args: ['-e', OSASCRIPT, '--', i.title, i.body],
    }));
  }

  if (platform === 'linux') {
    return normalized.map((i) => ({
      cmd: 'notify-send',
      args: ['-a', 'PR Dashboard', '--', i.title, i.body],
    }));
  }

  return [];
}

function buildNotificationItems(events, { dashboardUrl, lang = 'en' }) {
  const t = strings(lang);
  const visible = (events || []).filter((e) => e.notify !== false);
  if (!visible.length) return [];
  if (visible.length > 4) {
    return [{ url: dashboardUrl, title: t.summary(visible.length), body: t.summaryBody }];
  }
  return visible.map((e) => ({
    url: e.link || e.url,
    title: e.message,
    body: `${e.repo.split('/').pop()}#${e.number} · ${e.title}`,
  }));
}

function checkNotifyTool({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32') {
    const found = findInPath('powershell.exe', { env, platform });
    return found
      ? { ok: true, tool: 'powershell.exe', path: found }
      : { ok: false, tool: 'powershell.exe', hint: 'PowerShell is required for Windows toast notifications.' };
  }
  if (platform === 'darwin') {
    const tn = findInPath('terminal-notifier', { env, platform });
    if (tn) return { ok: true, tool: 'terminal-notifier', path: tn, clickable: true };
    const osa = findInPath('osascript', { env, platform });
    if (osa) {
      return {
        ok: true,
        tool: 'osascript',
        path: osa,
        clickable: false,
        hint: 'Install terminal-notifier for clickable notifications: brew install terminal-notifier',
      };
    }
    return { ok: false, tool: 'osascript', hint: 'Neither terminal-notifier nor osascript was found in PATH.' };
  }
  if (platform === 'linux') {
    const ns = findInPath('notify-send', { env, platform });
    return ns
      ? { ok: true, tool: 'notify-send', path: ns }
      : { ok: false, tool: 'notify-send', hint: 'Install libnotify (e.g. sudo apt install libnotify-bin) for desktop notifications.' };
  }
  return { ok: false, tool: null, hint: `Desktop notifications are not supported on "${platform}".` };
}

function createNotifier({
  platform = process.platform,
  env = process.env,
  spawnFn = spawn,
  logger = console,
  hasTerminalNotifier,
} = {}) {
  const warnedMissing = new Set();

  function send(items) {
    const useTn = hasTerminalNotifier !== undefined
      ? hasTerminalNotifier
      : (platform === 'darwin' && Boolean(findInPath('terminal-notifier', { env, platform })));
    const commands = notificationCommands(platform, items, { hasTerminalNotifier: useTn });
    const promises = commands.map((c) => new Promise((resolve) => {
      if (warnedMissing.has(c.cmd)) return resolve(false);
      let child;
      try {
        child = spawnFn(c.cmd, c.args, {
          env: c.env ? { ...env, ...c.env } : env,
          windowsHide: true,
          stdio: [c.stdin !== undefined ? 'pipe' : 'ignore', 'ignore', 'pipe'],
        });
      } catch (e) {
        if (e.code === 'ENOENT') {
          if (!warnedMissing.has(c.cmd)) {
            warnedMissing.add(c.cmd);
            logger.error(`[${new Date().toISOString()}] [notif] "${c.cmd}" not found; desktop notifications disabled.`);
          }
        } else {
          logger.error(`[${new Date().toISOString()}] [notif] ${e.message}`);
        }
        return resolve(false);
      }

      let stderr = '';
      if (child.stderr) child.stderr.on('data', (d) => { stderr += d; });
      child.on('error', (e) => {
        if (e.code === 'ENOENT') {
          if (!warnedMissing.has(c.cmd)) {
            warnedMissing.add(c.cmd);
            logger.error(`[${new Date().toISOString()}] [notif] "${c.cmd}" not found; desktop notifications disabled.`);
          }
        } else {
          logger.error(`[${new Date().toISOString()}] [notif] ${e.message}`);
        }
        resolve(false);
      });
      child.on('close', (code) => {
        if (code) {
          logger.error(`[${new Date().toISOString()}] [notif] ${c.cmd} failed (${code}): ${stderr.trim()}`);
          return resolve(false);
        }
        resolve(true);
      });
      if (c.stdin !== undefined && child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end(c.stdin);
      }
    }));
    return Promise.all(promises);
  }

  function notifyEvents(events, opts) {
    const items = buildNotificationItems(events, opts);
    if (!items.length) return Promise.resolve([]);
    return send(items);
  }

  return { send, notifyEvents };
}

module.exports = {
  TOAST_SCRIPT,
  OSASCRIPT,
  findInPath,
  notificationCommands,
  buildNotificationItems,
  checkNotifyTool,
  createNotifier,
};
