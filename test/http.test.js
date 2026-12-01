'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createServer, CSP, APP_ID } = require('../lib/http');
const { checkHealth } = require('../server');

function request({ port, method = 'GET', reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (body !== null && reqHeaders['Content-Length'] === undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders },
      (res) => {
        let resBody = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { resBody += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: resBody }));
      },
    );
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

describe('HTTP server hardening', () => {
  let server;
  let port;
  let refreshCount = 0;
  let followed = [];

  before(async () => {
    server = createServer({
      port: 0,
      version: '0.1.0-test',
      getState: () => ({
        viewer: { login: 'alex' },
        mine: [],
        review: [],
        reReview: [],
        following: [...followed],
        followingPrs: [],
        events: [],
        lang: 'en',
      }),
      refresh: async () => { refreshCount += 1; },
      updateFollowing: async ({ action, login }) => {
        if (action !== 'add' && action !== 'remove') {
          const err = new Error('Invalid action');
          err.statusCode = 400;
          throw err;
        }
        const cleaned = String(login || '').trim().replace(/^@+/, '').toLowerCase();
        if (!/^[a-z0-9-]+$/i.test(cleaned)) {
          const err = new Error('Invalid GitHub username');
          err.statusCode = 400;
          throw err;
        }
        if (action === 'add' && !followed.includes(cleaned)) followed.push(cleaned);
        if (action === 'remove') followed = followed.filter((u) => u !== cleaned);
        return { following: [...followed] };
      },
      runAction: async ({ action, prUrl }) => {
        if (prUrl !== 'https://example.com/acme/web-app/pull/1') {
          const err = new Error('PR not found');
          err.statusCode = 404;
          throw err;
        }
        return { ok: true, action };
      },
      checkUpdate: async () => ({ update: { supported: true, available: true, behind: 2, dirty: false }, state: { update: { supported: true, available: true, behind: 2, dirty: false } } }),
      runUpdate: async () => ({ ok: true, restarting: true, previousPid: process.pid }),
      getSettings: () => ({ pollSeconds: 120, staleDays: 3, ide: 'cursor', claude: true, reposDirs: ['~/dev'] }),
      updateSettings: async (body) => {
        if (body.pollSeconds < 15) {
          const err = new Error('pollSeconds too low');
          err.statusCode = 400;
          throw err;
        }
        return { settings: { ...body }, state: { pollSeconds: body.pollSeconds } };
      },
      logger: { error() {} },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves whitelisted static assets with strict CSP and security headers', async () => {
    for (const [reqPath, expectedType] of [
      ['/', 'text/html; charset=utf-8'],
      ['/index.html', 'text/html; charset=utf-8'],
      ['/app.js', 'text/javascript; charset=utf-8'],
      ['/app.css', 'text/css; charset=utf-8'],
      ['/favicon.svg', 'image/svg+xml; charset=utf-8'],
      ['/favicon-alert.svg', 'image/svg+xml; charset=utf-8'],
      ['/favicon-review.svg', 'image/svg+xml; charset=utf-8'],
      ['/favicon-ready.svg', 'image/svg+xml; charset=utf-8'],
    ]) {
      const res = await request({ port, reqPath });
      assert.equal(res.status, 200, reqPath);
      assert.equal(res.headers['content-type'], expectedType);
      assert.equal(res.headers['content-security-policy'], CSP);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['referrer-policy'], 'no-referrer');
      assert.equal(res.headers['x-frame-options'], 'DENY');
      assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');
    }
  });

  it('has no inline script or style blocks in public/index.html', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.ok(!/<style[\s>]/i.test(html));
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
    assert.ok(!/\son[a-z]+\s*=/i.test(html));
  });

  it('returns app identity, version, and pid from /api/health', async () => {
    const res = await request({ port, reqPath: '/api/health' });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-security-policy'], CSP);
    assert.deepEqual(JSON.parse(res.body), {
      app: APP_ID,
      version: '0.1.0-test',
      pid: process.pid,
    });
  });

  it('rejects requests with a non-localhost Host header and accepts uppercase LOCALHOST', async () => {
    const bad = await request({ port, reqPath: '/api/state', headers: { Host: `evil.example:${port}` } });
    assert.equal(bad.status, 403);

    const upper = await request({ port, reqPath: '/api/health', headers: { Host: `LOCALHOST:${port}` } });
    assert.equal(upper.status, 200);
  });

  it('rejects POST /api/refresh with a foreign Origin or cross-site Sec-Fetch-Site', async () => {
    const before = refreshCount;

    const foreignOrigin = await request({
      port,
      method: 'POST',
      reqPath: '/api/refresh',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(foreignOrigin.status, 403);
    assert.equal(refreshCount, before);

    const crossSite = await request({
      port,
      method: 'POST',
      reqPath: '/api/refresh',
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(crossSite.status, 403);
    assert.equal(refreshCount, before);

    const sameOrigin = await request({
      port,
      method: 'POST',
      reqPath: '/api/refresh',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(sameOrigin.status, 200);
    assert.equal(refreshCount, before + 1);
  });

  it('protects POST /api/following against CSRF, invalid payloads, and oversized bodies', async () => {
    const foreign = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login: 'alice' }),
    });
    assert.equal(foreign.status, 403);

    const crossSite = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login: 'alice' }),
    });
    assert.equal(crossSite.status, 403);

    const badJson = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: '{invalid',
    });
    assert.equal(badJson.status, 400);

    const tooLarge = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login: 'a'.repeat(3000) }),
    });
    assert.equal(tooLarge.status, 413);

    const badLogin = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login: 'bad user' }),
    });
    assert.equal(badLogin.status, 400);

    const added = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', login: '@Alice' }),
    });
    assert.equal(added.status, 200);
    assert.deepEqual(JSON.parse(added.body).following, ['alice']);

    const removed = await request({
      port,
      method: 'POST',
      reqPath: '/api/following',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remove', login: 'alice' }),
    });
    assert.equal(removed.status, 200);
    assert.deepEqual(JSON.parse(removed.body).following, []);
  });

  it('protects POST /api/action against CSRF and returns 404 / 200 appropriately', async () => {
    const foreign = await request({
      port,
      method: 'POST',
      reqPath: '/api/action',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'open-ide', prUrl: 'https://example.com/acme/web-app/pull/1' }),
    });
    assert.equal(foreign.status, 403);

    const unknownPr = await request({
      port,
      method: 'POST',
      reqPath: '/api/action',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'open-ide', prUrl: 'https://example.com/acme/web-app/pull/999' }),
    });
    assert.equal(unknownPr.status, 404);

    const ok = await request({
      port,
      method: 'POST',
      reqPath: '/api/action',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'open-ide', prUrl: 'https://example.com/acme/web-app/pull/1' }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.body), { ok: true, action: 'open-ide' });
  });

  it('protects POST /api/update and POST /api/update/check against CSRF', async () => {
    const foreignCheck = await request({
      port,
      method: 'POST',
      reqPath: '/api/update/check',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(foreignCheck.status, 403);

    const okCheck = await request({
      port,
      method: 'POST',
      reqPath: '/api/update/check',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(okCheck.status, 200);
    assert.equal(JSON.parse(okCheck.body).update.behind, 2);

    const foreign = await request({
      port,
      method: 'POST',
      reqPath: '/api/update',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(foreign.status, 403);

    const ok = await request({
      port,
      method: 'POST',
      reqPath: '/api/update',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).ok, true);
    assert.equal(JSON.parse(ok.body).restarting, true);
  });

  it('serves GET /api/settings and protects POST /api/settings against CSRF and invalid values', async () => {
    const getRes = await request({ port, reqPath: '/api/settings' });
    assert.equal(getRes.status, 200);
    assert.equal(JSON.parse(getRes.body).ide, 'cursor');
    assert.equal(JSON.parse(getRes.body).version, '0.1.0-test');

    const foreign = await request({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pollSeconds: 180 }),
    });
    assert.equal(foreign.status, 403);

    const invalid = await request({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pollSeconds: 5 }),
    });
    assert.equal(invalid.status, 400);

    const ok = await request({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pollSeconds: 180 }),
    });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).settings.pollSeconds, 180);
  });

  it('returns 404 for non-whitelisted paths and traversal attempts', async () => {
    for (const reqPath of ['/does-not-exist', '/server.js', '/../package.json', '/%2e%2e/package.json']) {
      const res = await request({ port, reqPath });
      assert.equal(res.status, 404, reqPath);
    }
  });

  it('bounds /api/health response size in checkHealth', async () => {
    const ok = await checkHealth(port);
    assert.equal(ok.running, true);
    assert.equal(ok.isSelf, true);

    const noisy = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('x'.repeat(20_000));
    });
    await new Promise((resolve) => noisy.listen(0, '127.0.0.1', resolve));
    try {
      const res = await checkHealth(noisy.address().port);
      assert.equal(res.running, true);
      assert.equal(res.isSelf, false);
    } finally {
      await new Promise((resolve) => noisy.close(resolve));
    }
  });
});
