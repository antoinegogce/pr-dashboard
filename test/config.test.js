'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  loadConfig,
  saveFollowing,
  saveConfigPatch,
  validateSettingsUpdate,
  resolveActionAi,
  isValidTicketUrlTemplate,
  normalizeLogin,
  detectLang,
  DEFAULTS,
  MAX_FOLLOWING,
} = require('../lib/config');

function makeTempConfig(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-cfg-'));
  const file = path.join(dir, 'config.json');
  if (content !== undefined) {
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
  }
  return { dir, file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

describe('config', () => {
  it('uses defaults when no config file, env, or flags are set', () => {
    const tmp = makeTempConfig(undefined);
    try {
      const { config, warnings } = loadConfig({ env: { PRD_CONFIG: tmp.file, LANG: 'en_US.UTF-8' } });
      assert.deepEqual(warnings, []);
      assert.deepEqual(config, { ...DEFAULTS, lang: 'en' });
    } finally {
      tmp.cleanup();
    }
  });

  it('applies priority order: defaults < config.json < PRD_* env < CLI flags', () => {
    const tmp = makeTempConfig({
      port: 5000,
      pollSeconds: 120,
      staleDays: 5,
      notify: false,
      filter: 'org:acme',
      lang: 'fr',
    });
    try {
      const { config, warnings } = loadConfig({
        env: {
          PRD_CONFIG: tmp.file,
          PRD_PORT: '6000',
          PRD_POLL_SECONDS: '90',
          PRD_NOTIFY: 'true',
          PRD_LANG: 'en',
        },
        flags: { port: '7000' },
      });
      assert.deepEqual(warnings, []);
      assert.equal(config.port, 7000);       // CLI flag wins over env and file
      assert.equal(config.pollSeconds, 90);  // env wins over file
      assert.equal(config.staleDays, 5);     // file wins over default
      assert.equal(config.notify, true);     // env wins over file
      assert.equal(config.filter, 'org:acme');
      assert.equal(config.lang, 'en');       // env wins over file
    } finally {
      tmp.cleanup();
    }
  });

  it('warns on unknown settings, invalid values, and falls back safely', () => {
    const tmp = makeTempConfig({
      port: 99999,
      pollSeconds: 2,
      staleDays: true,
      notify: 'maybe',
      lang: 'de',
      extraKey: 123,
    });
    try {
      const { config, warnings } = loadConfig({ env: { PRD_CONFIG: tmp.file, LANG: 'fr_FR.UTF-8' } });
      assert.equal(config.port, DEFAULTS.port);
      assert.equal(config.pollSeconds, DEFAULTS.pollSeconds);
      assert.equal(config.staleDays, DEFAULTS.staleDays);
      assert.equal(config.notify, true);
      assert.equal(config.lang, 'fr');
      assert.equal(warnings.length, 6);
      assert.ok(warnings.some((w) => w.includes('Unknown setting "extraKey"')));
      assert.ok(warnings.some((w) => w.includes('Unsupported "lang"')));
    } finally {
      tmp.cleanup();
    }
  });

  it('warns and ignores invalid or non-object JSON config files', () => {
    const badJson = makeTempConfig('{ broken json');
    const arrayJson = makeTempConfig('[1, 2, 3]');
    try {
      const r1 = loadConfig({ env: { PRD_CONFIG: badJson.file, LANG: 'en_US.UTF-8' } });
      assert.equal(r1.config.port, DEFAULTS.port);
      assert.equal(r1.warnings.length, 1);

      const r2 = loadConfig({ env: { PRD_CONFIG: arrayJson.file, LANG: 'en_US.UTF-8' } });
      assert.equal(r2.config.port, DEFAULTS.port);
      assert.equal(r2.warnings.length, 1);
    } finally {
      badJson.cleanup();
      arrayJson.cleanup();
    }
  });

  it('detects French and English locales from environment variables', () => {
    assert.equal(detectLang({ LC_ALL: 'fr_FR.UTF-8' }), 'fr');
    assert.equal(detectLang({ LANG: 'fr_CA.UTF-8' }), 'fr');
    assert.equal(detectLang({ LC_ALL: 'en_US.UTF-8', LANG: 'fr_FR.UTF-8' }), 'en');
    assert.equal(detectLang({ LANG: 'de_DE.UTF-8' }), 'en');
  });

  it('normalizes and validates GitHub usernames in following', () => {
    assert.equal(normalizeLogin(' @Alice '), 'alice');
    assert.equal(normalizeLogin('bob-dev'), 'bob-dev');
    assert.equal(normalizeLogin('bad user'), null);
    assert.equal(normalizeLogin('-starts-hyphen'), null);
    assert.equal(normalizeLogin('double--hyphen'), null);
    assert.equal(normalizeLogin('alice org:evil'), null);

    const tmp = makeTempConfig({ following: ['@Alice', 'bob', 'alice', 'bad user', 'carol-1'] });
    try {
      const { config, warnings } = loadConfig({ env: { PRD_CONFIG: tmp.file, LANG: 'en_US.UTF-8' } });
      assert.deepEqual(config.following, ['alice', 'bob', 'carol-1']);
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0].includes('bad user'));

      const envRes = loadConfig({
        env: { PRD_CONFIG: tmp.file, PRD_FOLLOWING: '@Dave, eve , @dave', LANG: 'en_US.UTF-8' },
      });
      assert.deepEqual(envRes.config.following, ['dave', 'eve']);
      assert.deepEqual(envRes.warnings, []);

      const many = Array.from({ length: MAX_FOLLOWING + 3 }, (_, i) => `user${i}`);
      const capped = loadConfig({
        env: { PRD_CONFIG: tmp.file, PRD_FOLLOWING: many.join(','), LANG: 'en_US.UTF-8' },
      });
      assert.equal(capped.config.following.length, MAX_FOLLOWING);
      assert.ok(capped.warnings.some((w) => w.includes(`maximum of ${MAX_FOLLOWING}`)));
    } finally {
      tmp.cleanup();
    }
  });

  it('persists following to config.json while preserving other keys', () => {
    const tmp = makeTempConfig({ port: 5151, filter: 'org:acme' });
    try {
      saveFollowing(tmp.file, ['alice', 'bob']);
      const saved = JSON.parse(fs.readFileSync(tmp.file, 'utf8'));
      assert.deepEqual(saved, { port: 5151, filter: 'org:acme', following: ['alice', 'bob'] });
    } finally {
      tmp.cleanup();
    }
  });

  it('defaults pollSeconds to 120 and validates opt-in local action settings', () => {
    assert.equal(DEFAULTS.pollSeconds, 120);

    const tmp = makeTempConfig({
      ide: 'Cursor',
      claude: true,
      reposDirs: ['~/dev', '  ', '~/work'],
      repoPaths: { 'Acme/Web-App': '~/custom/web', 'not a repo': '/tmp/x' },
    });
    try {
      const { config, warnings } = loadConfig({ env: { PRD_CONFIG: tmp.file, LANG: 'en_US.UTF-8' } });
      assert.equal(config.ide, 'cursor');
      assert.equal(config.claude, true);
      assert.deepEqual(config.reposDirs, ['~/dev', '~/work']);
      assert.deepEqual(config.repoPaths, { 'acme/web-app': '~/custom/web' });
      assert.equal(warnings.length, 2);
      assert.ok(warnings.some((w) => w.includes('reposDirs')));
      assert.ok(warnings.some((w) => w.includes('not a repo')));

      const envOverride = loadConfig({
        env: {
          PRD_CONFIG: tmp.file,
          PRD_IDE: 'not-allowed-ide',
          PRD_CLAUDE: 'false',
          PRD_REPOS_DIRS: `~/a${path.delimiter}~/b`,
          LANG: 'en_US.UTF-8',
        },
      });
      assert.equal(envOverride.config.ide, null); // invalid IDE falls back safely to disabled
      assert.equal(envOverride.config.claude, false);
      assert.deepEqual(envOverride.config.reposDirs, ['~/a', '~/b']);
      assert.ok(envOverride.warnings.some((w) => w.includes('Unsupported "ide"')));
    } finally {
      tmp.cleanup();
    }
  });

  it('validates settings updates and persists patches while preserving other keys', () => {
    const patch = validateSettingsUpdate({
      pollSeconds: 180,
      staleDays: 5,
      notify: false,
      filter: ' org:acme ',
      lang: 'auto',
      ide: 'cursor',
      claude: true,
      reposDirs: ['~/dev', ' ~/work ', '~/dev'],
    });
    assert.deepEqual(patch, {
      pollSeconds: 180,
      staleDays: 5,
      notify: false,
      filter: 'org:acme',
      lang: null,
      ide: 'cursor',
      claude: true,
      reposDirs: ['~/dev', '~/work'],
    });

    assert.throws(() => validateSettingsUpdate({ pollSeconds: 5 }), (e) => e.statusCode === 400);
    assert.throws(() => validateSettingsUpdate({ ide: 'evil-bin' }), (e) => e.statusCode === 400);
    assert.throws(() => validateSettingsUpdate({ lang: 'de' }), (e) => e.statusCode === 400);
    assert.throws(() => validateSettingsUpdate({ actionAi: 'unknown' }), (e) => e.statusCode === 400);

    assert.equal(resolveActionAi({ claude: true, actionAi: 'off' }), 'claude');
    assert.equal(resolveActionAi({ claude: false, actionAi: 'agent' }), 'agent');
    assert.equal(resolveActionAi({ claude: false, actionAi: 'off' }), 'off');
    assert.deepEqual(validateSettingsUpdate({ actionAi: 'agent', ghActions: true }), { actionAi: 'agent', claude: false, ghActions: true });

    assert.equal(isValidTicketUrlTemplate(''), true);
    assert.equal(isValidTicketUrlTemplate('https://jira.example.com/browse/{key}'), true);
    assert.equal(isValidTicketUrlTemplate('https://jira.example.com/browse/'), false);
    assert.equal(isValidTicketUrlTemplate('javascript:alert("{key}")'), false);
    assert.deepEqual(
      validateSettingsUpdate({ ticketUrlTemplate: ' https://jira.example.com/browse/{key} ' }),
      { ticketUrlTemplate: 'https://jira.example.com/browse/{key}' },
    );
    assert.throws(
      () => validateSettingsUpdate({ ticketUrlTemplate: 'javascript:alert({key})' }),
      (e) => e.statusCode === 400,
    );

    const tmp = makeTempConfig({ port: 4747, following: ['alice'], lang: 'fr', ide: 'code' });
    try {
      saveConfigPatch(tmp.file, { pollSeconds: 180, lang: null, ide: 'cursor', claude: true });
      const saved = JSON.parse(fs.readFileSync(tmp.file, 'utf8'));
      assert.deepEqual(saved, {
        port: 4747,
        following: ['alice'],
        pollSeconds: 180,
        ide: 'cursor',
        claude: true,
      });
    } finally {
      tmp.cleanup();
    }
  });

  it('refuses to save over a config file it cannot parse, and leaves it untouched', () => {
    for (const broken of ['{ "filter": "org:acme", "following": ["alice"], }', '["not", "an", "object"]', 'null']) {
      const tmp = makeTempConfig(broken);
      try {
        assert.throws(
          () => saveConfigPatch(tmp.file, { staleDays: 5 }),
          (err) => err.statusCode === 409 && err.message.includes(tmp.file),
        );
        assert.equal(fs.readFileSync(tmp.file, 'utf8'), broken);
      } finally {
        tmp.cleanup();
      }
    }
  });

  it('still saves when the config file is missing or empty', () => {
    for (const content of [undefined, '', ' \n']) {
      const tmp = makeTempConfig(content);
      try {
        saveConfigPatch(tmp.file, { staleDays: 5 });
        assert.deepEqual(JSON.parse(fs.readFileSync(tmp.file, 'utf8')), { staleDays: 5 });
      } finally {
        tmp.cleanup();
      }
    }
  });
});
