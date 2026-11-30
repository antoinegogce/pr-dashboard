'use strict';
// Cross-platform auto-start setup (Windows Startup shortcut, macOS LaunchAgent, Linux XDG .desktop).
// File/command generators are pure functions so they can be unit tested on any OS.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { LOG_FILE, DATA_DIR } = require('./config');

const MAC_LABEL = 'io.github.pr-dashboard';
const WIN_SHORTCUT_NAME = 'PR Dashboard.lnk';
const LINUX_DESKTOP_NAME = 'pr-dashboard.desktop';

const WIN_SHORTCUT_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  '$shell = New-Object -ComObject WScript.Shell',
  '$shortcut = $shell.CreateShortcut($env:PRD_SHORTCUT)',
  '$shortcut.TargetPath = $env:PRD_NODE',
  '$shortcut.Arguments = $env:PRD_ARGS',
  '$shortcut.WorkingDirectory = $env:PRD_CWD',
  '$shortcut.WindowStyle = 7',
  '$shortcut.Description = "PR Dashboard"',
  '$shortcut.Save()',
  '',
].join('\r\n');

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Desktop Entry string value escaping (applied before Exec tokenization by XDG parsers).
function escapeDesktopString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

// XDG Desktop Entry Exec quoting rule:
// 1. Escape literal '%' as '%%'.
// 2. If empty or containing any reserved character, wrap in double quotes and escape ", `, $, \.
// 3. Apply Desktop Entry string-level escaping (\ -> \\, etc.).
const XDG_RESERVED_RE = /[\s"'\\><~|&;$*?#()`]/;

function quoteXdgExecArg(arg) {
  const s = String(arg).replace(/%/g, '%%');
  let quoted = s;
  if (s === '' || XDG_RESERVED_RE.test(s)) {
    quoted = '"' + s.replace(/(["`$\\])/g, '\\$1') + '"';
  }
  return escapeDesktopString(quoted);
}

function quoteXdgExec(args) {
  return args.map(quoteXdgExecArg).join(' ');
}

function autostartPath(platform = process.platform, { env = process.env, homedir = os.homedir() } = {}) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') {
    const appData = env.APPDATA || pathMod.join(homedir, 'AppData', 'Roaming');
    return pathMod.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', WIN_SHORTCUT_NAME);
  }
  if (platform === 'darwin') {
    return pathMod.join(homedir, 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`);
  }
  if (platform === 'linux') {
    const configHome = env.XDG_CONFIG_HOME || pathMod.join(homedir, '.config');
    return pathMod.join(configHome, 'autostart', LINUX_DESKTOP_NAME);
  }
  return null;
}

// Pure generator: Windows PowerShell command creating the Startup shortcut via stdin & env vars.
function windowsShortcutCommand({ shortcutPath, nodePath, scriptPath, cwd }) {
  const safeScript = String(scriptPath).replace(/"/g, '\\"');
  return {
    cmd: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-Command', '-'],
    stdin: WIN_SHORTCUT_SCRIPT,
    env: {
      PRD_SHORTCUT: String(shortcutPath),
      PRD_NODE: String(nodePath),
      PRD_ARGS: `"${safeScript}" background`,
      PRD_CWD: String(cwd),
    },
  };
}

// Pure generator: macOS LaunchAgent plist including current PATH and LANG (XML-escaped).
function generateLaunchAgentPlist({ nodePath, scriptPath, cwd, logFile, env = {} }) {
  const pathVal = env.PATH || '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  const langVal = env.LANG || env.LC_ALL || '';
  const envEntries = [
    `    <key>PATH</key>\n    <string>${escapeXml(pathVal)}</string>`,
  ];
  if (langVal) {
    envEntries.push(`    <key>LANG</key>\n    <string>${escapeXml(langVal)}</string>`);
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(MAC_LABEL)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${escapeXml(nodePath)}</string>`,
    `    <string>${escapeXml(scriptPath)}</string>`,
    '    <string>start</string>',
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${escapeXml(cwd)}</string>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    ...envEntries,
    '  </dict>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>StandardOutPath</key>',
    `  <string>${escapeXml(logFile)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${escapeXml(logFile)}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

// Pure generator: Linux XDG autostart .desktop entry.
function generateDesktopEntry({ nodePath, scriptPath, cwd }) {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=PR Dashboard',
    'Comment=Local GitHub PR and review dashboard',
    `Exec=${quoteXdgExec([nodePath, scriptPath, 'background'])}`,
  ];
  if (cwd) lines.push(`Path=${escapeDesktopString(cwd)}`);
  lines.push('Terminal=false');
  lines.push('X-GNOME-Autostart-enabled=true');
  lines.push('');
  return lines.join('\n');
}

function isAutostartInstalled(opts = {}) {
  const target = autostartPath(opts.platform ?? process.platform, opts);
  return { installed: Boolean(target && fs.existsSync(target)), path: target };
}

function installAutostart({
  platform = process.platform,
  nodePath = process.execPath,
  scriptPath,
  cwd = path.dirname(scriptPath),
  logFile = LOG_FILE,
  dataDir = DATA_DIR,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const target = autostartPath(platform, { env, homedir });
  if (!target) throw new Error(`Auto-start is not supported on platform "${platform}".`);

  fs.mkdirSync(path.dirname(target), { recursive: true });

  if (platform === 'win32') {
    const command = windowsShortcutCommand({ shortcutPath: target, nodePath, scriptPath, cwd });
    const res = spawnSync(command.cmd, command.args, {
      input: command.stdin,
      env: { ...env, ...command.env },
      windowsHide: true,
      encoding: 'utf8',
    });
    if (res.error) throw res.error;
    if (res.status !== 0) throw new Error((res.stderr || `PowerShell exited with code ${res.status}`).trim());
    return { path: target };
  }

  if (platform === 'darwin') {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const content = generateLaunchAgentPlist({ nodePath, scriptPath, cwd, logFile, env });
    fs.writeFileSync(target, content, 'utf8');
    // Best-effort reload with launchctl if available
    try { execFileSync('launchctl', ['unload', target], { stdio: 'ignore' }); } catch { /* ignore */ }
    try { execFileSync('launchctl', ['load', target], { stdio: 'ignore' }); } catch { /* ignore */ }
    return { path: target };
  }

  if (platform === 'linux') {
    const content = generateDesktopEntry({ nodePath, scriptPath, cwd });
    fs.writeFileSync(target, content, 'utf8');
    return { path: target };
  }

  throw new Error(`Auto-start is not supported on platform "${platform}".`);
}

function uninstallAutostart({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const target = autostartPath(platform, { env, homedir });
  if (!target) throw new Error(`Auto-start is not supported on platform "${platform}".`);

  const existed = fs.existsSync(target);
  if (platform === 'darwin' && existed) {
    try { execFileSync('launchctl', ['unload', target], { stdio: 'ignore' }); } catch { /* ignore */ }
  }
  if (existed) fs.rmSync(target, { force: true });
  return { path: target, removed: existed };
}

module.exports = {
  MAC_LABEL,
  WIN_SHORTCUT_NAME,
  LINUX_DESKTOP_NAME,
  WIN_SHORTCUT_SCRIPT,
  escapeXml,
  escapeDesktopString,
  quoteXdgExecArg,
  quoteXdgExec,
  autostartPath,
  windowsShortcutCommand,
  generateLaunchAgentPlist,
  generateDesktopEntry,
  isAutostartInstalled,
  installAutostart,
  uninstallAutostart,
};
