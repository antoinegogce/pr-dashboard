'use strict';
// Cross-platform auto-start setup (Windows Startup shortcut, macOS LaunchAgent, Linux XDG .desktop).
// File/command generators are pure functions so they can be unit tested on any OS.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { LOG_FILE, DATA_DIR } = require('./config');

const MAC_LABEL = 'io.github.pr-dashboard';
const WIN_SHORTCUT_NAME = 'PR Dashboard.lnk';
const LINUX_DESKTOP_NAME = 'pr-dashboard.desktop';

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

// Pure generator: manual Windows Startup shortcut instructions (avoids scripted persistence
// via PowerShell / WScript.Shell, which corporate EDR tools commonly flag).
function windowsManualInstructions({ nodePath, scriptPath }) {
  const target = `"${String(nodePath)}" "${String(scriptPath)}" background`;
  return [
    'Automatic Windows Startup shortcut creation is disabled to avoid triggering endpoint security (EDR) persistence alerts.',
    'You can either run "node server.js background" manually, or create a Startup shortcut yourself:',
    '  1. Press Win + R, type shell:startup, and press Enter',
    '  2. Right-click -> New -> Shortcut',
    `  3. Location: ${target}`,
    '  4. Name it "PR Dashboard" and set Run to "Minimized" in the shortcut Properties',
  ].join('\n');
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

  if (platform === 'win32') {
    return {
      manual: true,
      path: target,
      instructions: windowsManualInstructions({ nodePath, scriptPath }),
    };
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });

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
  escapeXml,
  escapeDesktopString,
  quoteXdgExecArg,
  quoteXdgExec,
  autostartPath,
  windowsManualInstructions,
  generateLaunchAgentPlist,
  generateDesktopEntry,
  isAutostartInstalled,
  installAutostart,
  uninstallAutostart,
};
