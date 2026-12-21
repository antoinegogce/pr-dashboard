'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseScopes, parseVisibleOrgs, runDoctor } = require('../lib/doctor');

describe('doctor parsers', () => {
  it('parses classic token scopes from gh auth status output', () => {
    const out = `github.com
  Logged in to github.com account alex (keyring)
  - Token scopes: 'gist', 'read:org', 'repo'
`;
    assert.deepEqual(parseScopes(out), ['gist', 'read:org', 'repo']);
    assert.equal(parseScopes('Logged in without classic scopes line'), null);
  });

  it('parses visible organizations from GraphQL response', () => {
    const json = JSON.stringify({
      data: {
        viewer: {
          organizations: {
            nodes: [{ login: 'acme' }, { login: 'acme-labs' }, null],
          },
        },
      },
    });
    assert.deepEqual(parseVisibleOrgs(json), ['acme', 'acme-labs']);
    assert.deepEqual(parseVisibleOrgs('{"data":{"viewer":{"organizations":{"nodes":[]}}}}'), []);
    assert.equal(parseVisibleOrgs('not json'), null);
    assert.equal(parseVisibleOrgs('{}'), null);
  });

  it('reports Daily digest scope/AI CLI and actionAi in doctor checks', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-doc-'));
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({
      digestFilter: 'org:acme',
      digestAi: 'agent',
      actionAi: 'agent',
    }), 'utf8');
    try {
      const report = runDoctor({
        env: { PRD_CONFIG: configFile, PATH: dir, LANG: 'en_US.UTF-8' },
        platform: 'linux',
      });
      const cfg = report.checks.find((c) => c.label === 'Configuration');
      assert.ok(cfg.detail.includes('digestFilter="org:acme"'));
      assert.ok(cfg.detail.includes('digestAi=agent'));
      assert.ok(cfg.detail.includes('actionAi=agent'));

      const local = report.checks.find((c) => c.label === 'Local actions');
      assert.ok(local);
      assert.ok(local.detail.includes('agent=not found in PATH'));

      const digest = report.checks.find((c) => c.label === 'Daily digest');
      assert.ok(digest);
      assert.equal(digest.status, 'warn');
      assert.ok(digest.detail.includes('scope="org:acme"'));
      assert.ok(digest.detail.includes('ai=agent (not found in PATH)'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
