'use strict';
// Localhost-only HTTP server with strict security headers, Host/Origin checks,
// and static file allowlisting.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = 'pr-dashboard';
const MAX_BODY_BYTES = 2048;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://avatars.githubusercontent.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

const STATIC_ALLOWLIST = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/app.css', { file: 'app.css', type: 'text/css; charset=utf-8' }],
  ['/favicon.svg', { file: 'favicon.svg', type: 'image/svg+xml; charset=utf-8' }],
  ['/favicon-alert.svg', { file: 'favicon-alert.svg', type: 'image/svg+xml; charset=utf-8' }],
  ['/favicon-review.svg', { file: 'favicon-review.svg', type: 'image/svg+xml; charset=utf-8' }],
  ['/favicon-ready.svg', { file: 'favicon-ready.svg', type: 'image/svg+xml; charset=utf-8' }],
]);

function sendText(res, status, text) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      total += chunk.length;
      if (total > maxBytes) {
        failed = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        return reject(err);
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Request body must be a JSON object');
          err.statusCode = 400;
          return reject(err);
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function createServer({
  port = 4747,
  version = '0.0.0',
  publicDir = path.join(__dirname, '..', 'public'),
  getState,
  getSettings,
  updateSettings,
  refresh,
  getDigest,
  refreshDigest,
  summarizeDigest,
  updateFollowing,
  runAction,
  checkUpdate,
  runUpdate,
  logger = console,
}) {
  const server = http.createServer(async (req, res) => {
    const actualPort = server.address()?.port ?? port;
    const allowedHosts = new Set([`localhost:${actualPort}`, `127.0.0.1:${actualPort}`]);
    const allowedOrigins = new Set([`http://localhost:${actualPort}`, `http://127.0.0.1:${actualPort}`]);

    // DNS rebinding protection: only localhost / 127.0.0.1 on the bound port may access the server.
    const host = String(req.headers.host || '').toLowerCase();
    if (!allowedHosts.has(host)) {
      return sendText(res, 403, 'Forbidden');
    }

    let pathname;
    let searchParams;
    try {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = parsedUrl.pathname;
      searchParams = parsedUrl.searchParams;
    } catch {
      return sendText(res, 400, 'Bad request');
    }

    const isCrossOriginPost = () => {
      const origin = req.headers.origin;
      const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      return (origin !== undefined && !allowedOrigins.has(String(origin).toLowerCase())) || fetchSite === 'cross-site';
    };

    try {
      if (req.method === 'GET') {
        if (pathname === '/api/health') {
          return sendJson(res, { app: APP_ID, version, pid: process.pid });
        }
        if (pathname === '/api/state') {
          return sendJson(res, getState());
        }
        if (pathname === '/api/digest' && getDigest) {
          const period = searchParams.get('period') || 'last-workday';
          const result = await getDigest({ period });
          return sendJson(res, result);
        }
        if (pathname === '/api/settings' && getSettings) {
          return sendJson(res, { ...getSettings(), version });
        }
        const entry = STATIC_ALLOWLIST.get(pathname);
        if (entry) {
          const fullPath = path.join(publicDir, entry.file);
          const content = await fs.promises.readFile(fullPath);
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': entry.type,
            'Cache-Control': 'no-store',
          });
          return res.end(content);
        }
        return sendText(res, 404, 'Not found');
      }

      if (req.method === 'POST' && pathname === '/api/refresh') {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        if (refresh) await refresh();
        return sendJson(res, getState());
      }

      if (req.method === 'POST' && pathname === '/api/digest/refresh' && refreshDigest) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const body = await readJsonBody(req);
        const result = await refreshDigest({ period: body.period || 'last-workday' });
        return sendJson(res, result);
      }

      if (req.method === 'POST' && pathname === '/api/digest/summary' && summarizeDigest) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const body = await readJsonBody(req);
        const result = await summarizeDigest({
          period: body.period || 'last-workday',
          localOnly: Boolean(body.localOnly),
          defaultBranchOnly: body.defaultBranchOnly !== false,
          force: Boolean(body.force),
        });
        return sendJson(res, result);
      }

      if (req.method === 'POST' && pathname === '/api/following' && updateFollowing) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const body = await readJsonBody(req);
        const nextState = await updateFollowing({ action: body.action, login: body.login });
        return sendJson(res, nextState);
      }

      if (req.method === 'POST' && pathname === '/api/action' && runAction) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const body = await readJsonBody(req);
        const result = await runAction({ action: body.action, prUrl: body.prUrl });
        return sendJson(res, result);
      }

      if (req.method === 'POST' && pathname === '/api/update/check' && checkUpdate) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const result = await checkUpdate();
        return sendJson(res, result);
      }

      if (req.method === 'POST' && pathname === '/api/update' && runUpdate) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const result = await runUpdate();
        return sendJson(res, result);
      }

      if (req.method === 'POST' && pathname === '/api/settings' && updateSettings) {
        if (isCrossOriginPost()) return sendText(res, 403, 'Forbidden');
        const body = await readJsonBody(req);
        const result = await updateSettings(body);
        return sendJson(res, result);
      }

      return sendText(res, 404, 'Not found');
    } catch (e) {
      if (e.statusCode === 400 || e.statusCode === 404 || e.statusCode === 409 || e.statusCode === 413) {
        return sendJson(res, { error: e.message }, e.statusCode);
      }
      logger.error(`[${new Date().toISOString()}] [http] ${e.message}`);
      return sendText(res, 500, 'Internal server error');
    }
  });

  return server;
}

module.exports = { APP_ID, CSP, SECURITY_HEADERS, STATIC_ALLOWLIST, createServer };
