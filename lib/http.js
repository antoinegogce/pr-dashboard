'use strict';
// Localhost-only HTTP server with strict security headers, Host/Origin checks,
// and static file allowlisting.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = 'pr-dashboard';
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

function createServer({
  port = 4747,
  version = '0.0.0',
  publicDir = path.join(__dirname, '..', 'public'),
  getState,
  refresh,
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
    try {
      pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    } catch {
      return sendText(res, 400, 'Bad request');
    }

    try {
      if (req.method === 'GET') {
        if (pathname === '/api/health') {
          return sendJson(res, { app: APP_ID, version, pid: process.pid });
        }
        if (pathname === '/api/state') {
          return sendJson(res, getState());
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
        const origin = req.headers.origin;
        const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
        if ((origin !== undefined && !allowedOrigins.has(String(origin).toLowerCase())) || fetchSite === 'cross-site') {
          return sendText(res, 403, 'Forbidden');
        }
        if (refresh) await refresh();
        return sendJson(res, getState());
      }

      return sendText(res, 404, 'Not found');
    } catch (e) {
      logger.error(`[${new Date().toISOString()}] [http] ${e.message}`);
      return sendText(res, 500, 'Internal server error');
    }
  });

  return server;
}

module.exports = { APP_ID, CSP, SECURITY_HEADERS, STATIC_ALLOWLIST, createServer };
