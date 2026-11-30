'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  MAC_LABEL,
  WIN_SHORTCUT_SCRIPT,
  escapeXml,
  quoteXdgExecArg,
  autostartPath,
  windowsShortcutCommand,
  generateLaunchAgentPlist,
  generateDesktopEntry,
} = require('../lib/autostart');

describe('autostartPath', () => {
  it('computes platform-specific paths', () => {
    assert.equal(
      autostartPath('win32', { env: { APPDATA: 'D:\\Profiles\\alice\\AppData\\Roaming' }, homedir: 'D:\\Profiles\\alice' }),
      'D:\\Profiles\\alice\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\PR Dashboard.lnk',
    );
    assert.equal(
      autostartPath('darwin', { env: {}, homedir: '/Users/alice' }),
      `/Users/alice/Library/LaunchAgents/${MAC_LABEL}.plist`,
    );
    assert.equal(
      autostartPath('linux', { env: {}, homedir: '/home/alice' }),
      '/home/alice/.config/autostart/pr-dashboard.desktop',
    );
    assert.equal(
      autostartPath('linux', { env: { XDG_CONFIG_HOME: '/home/alice/.xdg' }, homedir: '/home/alice' }),
      '/home/alice/.xdg/autostart/pr-dashboard.desktop',
    );
  });
});

describe('windowsShortcutCommand', () => {
  it('passes script via stdin and all paths via environment variables', () => {
    const cmd = windowsShortcutCommand({
      shortcutPath: 'D:\\Profiles\\alice\\Startup\\PR Dashboard.lnk',
      nodePath: 'C:\\Program Files\\nodejs\\node.exe',
      scriptPath: 'D:\\Profiles\\alice\\my apps\\pr-dashboard\\server.js',
      cwd: 'D:\\Profiles\\alice\\my apps\\pr-dashboard',
    });

    assert.equal(cmd.cmd, 'powershell.exe');
    assert.deepEqual(cmd.args, ['-NoProfile', '-NonInteractive', '-Command', '-']);
    assert.equal(cmd.stdin, WIN_SHORTCUT_SCRIPT);
    assert.ok(!cmd.stdin.includes('alice'));
    assert.equal(cmd.env.PRD_SHORTCUT, 'D:\\Profiles\\alice\\Startup\\PR Dashboard.lnk');
    assert.equal(cmd.env.PRD_NODE, 'C:\\Program Files\\nodejs\\node.exe');
    assert.equal(cmd.env.PRD_ARGS, '"D:\\Profiles\\alice\\my apps\\pr-dashboard\\server.js" background');
    assert.equal(cmd.env.PRD_CWD, 'D:\\Profiles\\alice\\my apps\\pr-dashboard');
  });
});

describe('generateLaunchAgentPlist', () => {
  it('includes Label, ProgramArguments, PATH, LANG, and escapes XML special characters', () => {
    const plist = generateLaunchAgentPlist({
      nodePath: '/opt/homebrew/bin/node',
      scriptPath: '/Users/a&b/pr <dash>/server.js',
      cwd: "/Users/a&b/pr 'dash'",
      logFile: '/Users/a&b/.pr-dashboard/dashboard.log',
      env: {
        PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
        LANG: 'fr_FR.UTF-8',
      },
    });

    assert.ok(plist.includes(`<string>${MAC_LABEL}</string>`));
    assert.ok(plist.includes('<key>PATH</key>\n    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>'));
    assert.ok(plist.includes('<key>LANG</key>\n    <string>fr_FR.UTF-8</string>'));
    assert.ok(plist.includes('<string>/Users/a&amp;b/pr &lt;dash&gt;/server.js</string>'));
    assert.ok(plist.includes('<string>/Users/a&amp;b/pr &apos;dash&apos;</string>'));
    assert.ok(plist.includes('<key>RunAtLoad</key>\n  <true/>'));
    assert.equal(escapeXml(`<&>"'`), '&lt;&amp;&gt;&quot;&apos;');
  });
});

describe('generateDesktopEntry and XDG Exec quoting', () => {
  it('follows the XDG Desktop Entry Exec quoting and string escaping rules', () => {
    assert.equal(quoteXdgExecArg('/usr/bin/node'), '/usr/bin/node');
    assert.equal(quoteXdgExecArg('/home/alice/my dir/server.js'), '"/home/alice/my dir/server.js"');
    assert.equal(quoteXdgExecArg('a$b`c"d\\e'), '"a\\$b\\`c\\"d\\\\e"'.replace(/\\/g, '\\\\'));
    // Specifically verify literal backslash -> 4 backslashes inside quoted Exec value
    assert.equal(quoteXdgExecArg('a\\b'), '"a\\\\\\\\b"');
    // Literal '$' inside quoted Exec value -> \\$
    assert.equal(quoteXdgExecArg('$HOME/app'), '"\\\\$HOME/app"');
    // Literal '%' -> %%
    assert.equal(quoteXdgExecArg('/opt/100%/app'), '/opt/100%%/app');
  });

  it('generates a valid .desktop file with quoted Exec line', () => {
    const desktop = generateDesktopEntry({
      nodePath: '/usr/local/bin/node',
      scriptPath: '/home/alice/my tools/pr-dashboard/server.js',
      cwd: '/home/alice/my tools/pr-dashboard',
    });

    assert.ok(desktop.startsWith('[Desktop Entry]\n'));
    assert.ok(desktop.includes('Type=Application\n'));
    assert.ok(desktop.includes('Exec=/usr/local/bin/node "/home/alice/my tools/pr-dashboard/server.js" background\n'));
    assert.ok(desktop.includes('Terminal=false\n'));
    assert.ok(desktop.includes('X-GNOME-Autostart-enabled=true\n'));
  });
});
