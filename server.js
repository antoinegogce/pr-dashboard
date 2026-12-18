#!/usr/bin/env node
'use strict';
// CLI entrypoint for PR Dashboard.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');

const pkg = require('./package.json');
const { loadConfig, DATA_DIR, LOG_FILE } = require('./lib/config');
const { strings } = require('./lib/i18n');
const { createDashboard } = require('./lib/dashboard');
const { createDemoDashboard } = require('./lib/demo');
const { createServer, APP_ID } = require('./lib/http');
const { createNotifier } = require('./lib/notify');
const { installAutostart, uninstallAutostart } = require('./lib/autostart');
const { runDoctor, formatDoctor } = require('./lib/doctor');
const { createUpdater, checkForUpdate, applyUpdate } = require('./lib/updater');

const USAGE = `Usage: pr-dashboard [command] [options]

Commands:
  start                 Run the dashboard in the foreground (default)
  background            Start the dashboard detached in the background
  stop                  Stop the running background dashboard
  status                Check whether the dashboard is running
  update                Pull latest commits (--ff-only) and restart if running
  demo                  Run with generic demo data (no gh calls or notifications)
  doctor                Verify Node, gh, scopes, notifications, auto-start, and config
  test-notify           Send a test desktop notification
  autostart install     Enable launching PR Dashboard on login
  autostart uninstall   Disable launching PR Dashboard on login

Options:
  -p, --port <port>     Port to listen on (default: 4747)
  -l, --lang <en|fr>    Override UI and notification language
  --background          Alias for "background"
  -v, --version         Print version
  -h, --help            Show this help
`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MAX_HEALTH_BYTES = 4096;

function checkHealth(port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/health', timeout: timeoutMs },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_HEALTH_BYTES) {
            req.destroy();
            return finish({ running: true, isSelf: false });
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          if (res.statusCode !== 200) return finish({ running: true, isSelf: false });
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            finish({ running: true, isSelf: data?.app === APP_ID, data });
          } catch {
            finish({ running: true, isSelf: false });
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); finish({ running: false }); });
    req.on('error', () => finish({ running: false }));
  });
}

function printWarnings(warnings) {
  for (const w of warnings) console.warn(`[config] ${w}`);
}

function spawnDetachedServer(flags = {}) {
  const dataDir = process.env.PRD_HOME || DATA_DIR;
  const logFile = process.env.PRD_HOME ? path.join(dataDir, 'dashboard.log') : LOG_FILE;
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const childArgs = [__filename, 'start'];
  if (flags.port) childArgs.push('--port', String(flags.port));
  if (flags.lang) childArgs.push('--lang', String(flags.lang));

  const out = fs.openSync(logFile, 'w', 0o600);
  const child = spawn(process.execPath, childArgs, {
    cwd: __dirname,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  fs.closeSync(out);
  return { child, logFile };
}

function startServer(config, { demo = false, configFile = null, flags = {} } = {}) {
  const dashboard = demo ? createDemoDashboard(config) : createDashboard(config, { configFile });
  const updater = demo
    ? null
    : createUpdater({
      repoDir: __dirname,
      onUpdate: (info) => dashboard.setUpdateInfo(info),
    });

  let restarting = false;
  let server;

  function scheduleRestart() {
    if (restarting) return;
    restarting = true;
    setTimeout(() => {
      dashboard.stop();
      updater?.stop();
      let spawned = false;
      const launchNext = () => {
        if (spawned) return;
        spawned = true;
        spawnDetachedServer(flags);
        process.exit(0);
      };
      server.close(launchNext);
      server.closeAllConnections?.();
      setTimeout(launchNext, 1500).unref();
    }, 150).unref();
  }

  const checkUpdate = demo
    ? async () => ({ update: dashboard.getState().update, state: dashboard.getState() })
    : async () => {
      const update = await updater.check();
      return { update, state: dashboard.getState() };
    };

  const runUpdate = demo
    ? dashboard.runUpdate
    : async () => {
      const res = await updater.apply();
      scheduleRestart();
      return { ...res, restarting: true, previousPid: process.pid };
    };

  server = createServer({
    port: config.port,
    version: pkg.version,
    getState: dashboard.getState,
    getSettings: dashboard.getSettings,
    updateSettings: dashboard.updateSettings,
    refresh: dashboard.poll,
    getDigest: dashboard.getDigest,
    refreshDigest: dashboard.refreshDigest,
    summarizeDigest: dashboard.summarizeDigest,
    updateFollowing: dashboard.updateFollowing,
    runAction: dashboard.runAction,
    checkUpdate,
    runUpdate,
  });

  const shutdown = () => {
    dashboard.stop();
    updater?.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    const health = await checkHealth(config.port);
    if (health.running && health.isSelf) {
      console.error(`PR Dashboard is already running on http://localhost:${config.port}/ (pid ${health.data.pid}).`);
      process.exit(0);
    }
    console.error(`Port ${config.port} is already in use by another process.`);
    process.exit(1);
  });

  server.listen(config.port, '127.0.0.1', () => {
    const url = `http://localhost:${config.port}/`;
    if (demo) {
      console.log(`PR Dashboard (demo mode): ${url} (lang=${config.lang})`);
    } else {
      const extra = config.filter ? `, filter "${config.filter}"` : '';
      console.log(`PR Dashboard: ${url} (polling every ${config.pollSeconds}s${extra})`);
      dashboard.start();
      updater.start();
    }
  });
}

async function cmdBackground(config, flags) {
  const health = await checkHealth(config.port);
  if (health.running && health.isSelf) {
    console.log(`PR Dashboard is already running on http://localhost:${config.port}/ (pid ${health.data.pid}).`);
    return 0;
  }
  if (health.running && !health.isSelf) {
    console.error(`Port ${config.port} is already in use by another process.`);
    return 1;
  }

  const { child, logFile } = spawnDetachedServer(flags);

  // Wait briefly so the user gets immediate confirmation that the server is listening.
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    const h = await checkHealth(config.port, 500);
    if (h.running && h.isSelf) {
      console.log(`PR Dashboard started in background (pid ${h.data.pid}) — http://localhost:${config.port}/ — logs: ${logFile}`);
      return 0;
    }
  }
  console.log(`PR Dashboard starting in background (pid ${child.pid}) — http://localhost:${config.port}/ — logs: ${logFile}`);
  return 0;
}

async function cmdStop(config) {
  const health = await checkHealth(config.port);
  if (!health.running) {
    console.log(`PR Dashboard is not running on port ${config.port}.`);
    return 0;
  }
  if (!health.isSelf || !Number.isInteger(health.data?.pid) || health.data.pid <= 0) {
    console.error(`Port ${config.port} is in use by another application; refusing to stop it.`);
    return 1;
  }

  try {
    process.kill(health.data.pid, 'SIGTERM');
  } catch (e) {
    if (e.code !== 'ESRCH') {
      console.error(`Failed to stop pid ${health.data.pid}: ${e.message}`);
      return 1;
    }
  }

  for (let i = 0; i < 30; i++) {
    await sleep(100);
    const after = await checkHealth(config.port, 500);
    if (!after.running) {
      console.log(`PR Dashboard stopped (pid ${health.data.pid}).`);
      return 0;
    }
  }
  console.error(`Sent SIGTERM to pid ${health.data.pid}, but port ${config.port} is still responding.`);
  return 1;
}

async function cmdStatus(config) {
  const health = await checkHealth(config.port);
  if (health.running && health.isSelf) {
    console.log(`PR Dashboard v${health.data.version} is running on http://localhost:${config.port}/ (pid ${health.data.pid})`);
    return 0;
  }
  if (health.running) {
    console.log(`Port ${config.port} is in use by another process (not ${APP_ID}).`);
    return 1;
  }
  console.log(`PR Dashboard is not running on port ${config.port}.`);
  return 1;
}

async function cmdUpdate(config, flags) {
  const info = await checkForUpdate({ repoDir: __dirname });
  if (!info.supported) {
    console.error('Automatic updates require running PR Dashboard from a git clone with an upstream branch.');
    return 1;
  }
  if (!info.available) {
    console.log(`PR Dashboard is already up to date (${info.branch} @ ${info.currentSha}).`);
    return 0;
  }
  if (info.dirty) {
    console.error('Local uncommitted changes detected. Commit, stash, or run "git pull" manually.');
    return 1;
  }
  try {
    const res = await applyUpdate({ repoDir: __dirname });
    console.log(`Updated PR Dashboard to ${res.currentSha} (${info.behind} commit(s) pulled).`);
  } catch (e) {
    console.error(e.message);
    return 1;
  }
  const health = await checkHealth(config.port);
  if (health.running && health.isSelf) {
    const stopCode = await cmdStop(config);
    if (stopCode !== 0) return stopCode;
    return cmdBackground(config, flags);
  }
  return 0;
}

async function cmdTestNotify(config) {
  const t = strings(config.lang);
  const notifier = createNotifier();
  const results = await notifier.send([{
    url: `http://localhost:${config.port}/`,
    title: 'PR Dashboard',
    body: t.testBody,
  }]);
  if (results.length && results.every(Boolean)) {
    console.log('Test notification sent.');
    return 0;
  }
  console.error('Could not send test notification (see error above).');
  return 1;
}

function cmdAutostart(subcommand) {
  if (subcommand === 'install') {
    const res = installAutostart({ scriptPath: __filename, cwd: __dirname });
    if (res.manual) {
      console.log(res.instructions);
      return 0;
    }
    console.log(`Auto-start installed: ${res.path}`);
    return 0;
  }
  if (subcommand === 'uninstall') {
    const res = uninstallAutostart();
    console.log(res.removed ? `Auto-start removed: ${res.path}` : `Auto-start was not installed (${res.path}).`);
    return 0;
  }
  console.error('Usage: pr-dashboard autostart <install|uninstall>');
  return 1;
}

async function main(argv = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        port: { type: 'string', short: 'p' },
        lang: { type: 'string', short: 'l' },
        background: { type: 'boolean', default: false },
        'test-notify': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    return 1;
  }

  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (values.version) {
    console.log(pkg.version);
    return 0;
  }

  let command = positionals[0] || 'start';
  if (values.background) command = 'background';
  else if (values['test-notify']) command = 'test-notify';

  const flags = { port: values.port, lang: values.lang };
  const { config, warnings, configFile } = loadConfig({ flags });

  switch (command) {
    case 'start':
      printWarnings(warnings);
      startServer(config, { demo: false, configFile, flags });
      return null; // keeps running
    case 'demo':
      printWarnings(warnings);
      startServer(config, { demo: true, configFile, flags });
      return null; // keeps running
    case 'background':
      printWarnings(warnings);
      return cmdBackground(config, flags);
    case 'stop':
      return cmdStop(config);
    case 'status':
      return cmdStatus(config);
    case 'update':
      printWarnings(warnings);
      return cmdUpdate(config, flags);
    case 'doctor': {
      const report = runDoctor({ flags });
      console.log(formatDoctor(report));
      return report.ok ? 0 : 1;
    }
    case 'test-notify':
      printWarnings(warnings);
      return cmdTestNotify(config);
    case 'autostart':
      return cmdAutostart(positionals[1]);
    default:
      console.error(`Unknown command: ${command}\n\n${USAGE}`);
      return 1;
  }
}

if (require.main === module) {
  main().then((code) => {
    if (typeof code === 'number') process.exit(code);
  }).catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}

module.exports = { main, checkHealth };
