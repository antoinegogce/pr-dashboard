'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createServer, CSP, APP_ID } = require('../lib/http');

function request({ port, method = 'GET', reqPath = '/', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('HTTP server hardening', () => {
  let server;
  let port;
  let refreshCount = 0;

  before(async () => {
    server = createServer({
      port: 0,
      version: '0.1.0-test',
      getState: () => ({ viewer: { login: 'alex' }, mine: [], review: [], reReview: [], events: [], lang: 'en' }),
      refresh: async () => { refreshCount += 1; },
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
    ]) {
      const res = await request({ port, reqPath });
      assert.equal(res.status, 200, reqPath);
      assert.equal(res.headers['content-type'], expectedType);
      assert.equal(res.headers['content-security-policy'], CSP);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['referrer-policy'], 'no-referrer');
      assert.equal(res.headers['x-frame-options'], 'DENY');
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

  it('rejects requests with a non-localhost Host header (DNS rebinding)', async () => {
    const res = await request({ port, reqPath: '/api/state', headers: { Host: `evil.example:${port}` } });
    assert.equal(res.status, 403);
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

  it('returns 404 for non-whitelisted paths and traversal attempts', async () => {
    for (const reqPath of ['/does-not-exist', '/server.js', '/../package.json', '/%2e%2e/package.json']) {
      const res = await request({ port, reqPath });
      assert.equal(res.status, 404, reqPath);
    }
  });
});
