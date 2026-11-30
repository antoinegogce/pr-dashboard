'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseScopes, parseVisibleOrgs } = require('../lib/doctor');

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
});
