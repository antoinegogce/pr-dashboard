'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  computeDateRange,
  hasDigestScope,
  resolveDigestFilter,
  isBotAuthor,
  extractTicket,
} = require('../lib/digest');
const { fetchMergedDigest } = require('../lib/github');
const {
  buildDigestPrompt,
  parseSummaryOutput,
  buildSummaryCliCommand,
  classifyAiError,
  createDigestSummarizer,
} = require('../lib/digest-ai');
const { loadConfig, validateSettingsUpdate } = require('../lib/config');
const { createDashboard } = require('../lib/dashboard');
const { createDemoDashboard } = require('../lib/demo');
const { createServer } = require('../lib/http');

describe('digest helpers', () => {
  it('computes last-workday, today, and 7d ranges including Monday weekend rollup', () => {
    // Friday 2026-12-18 -> Thursday 2026-12-17
    assert.deepEqual(
      computeDateRange('last-workday', new Date(2026, 11, 18, 9, 0)),
      { period: 'last-workday', from: '2026-12-17', to: '2026-12-17', queryValue: '2026-12-17' },
    );
    // Monday 2026-12-14 -> Friday 2026-12-11 .. Sunday 2026-12-13
    assert.deepEqual(
      computeDateRange('last-workday', new Date(2026, 11, 14, 8, 30)),
      { period: 'last-workday', from: '2026-12-11', to: '2026-12-13', queryValue: '2026-12-11..2026-12-13' },
    );
    // Sunday 2026-12-13 -> Friday 2026-12-11 .. Saturday 2026-12-12
    assert.deepEqual(
      computeDateRange('last-workday', new Date(2026, 11, 13, 12, 0)),
      { period: 'last-workday', from: '2026-12-11', to: '2026-12-12', queryValue: '2026-12-11..2026-12-12' },
    );
    // Saturday 2026-12-12 -> Friday 2026-12-11
    assert.deepEqual(
      computeDateRange('last-workday', new Date(2026, 11, 12, 12, 0)),
      { period: 'last-workday', from: '2026-12-11', to: '2026-12-11', queryValue: '2026-12-11' },
    );
    // Today
    assert.deepEqual(
      computeDateRange('today', new Date(2026, 11, 18, 10, 0)),
      { period: 'today', from: '2026-12-18', to: '2026-12-18', queryValue: '2026-12-18' },
    );
    // 7d inclusive
    assert.deepEqual(
      computeDateRange('7d', new Date(2026, 11, 18, 10, 0)),
      { period: '7d', from: '2026-12-12', to: '2026-12-18', queryValue: '2026-12-12..2026-12-18' },
    );
  });

  it('validates scope qualifiers and resolves digestFilter with fallback to filter', () => {
    assert.equal(hasDigestScope('org:acme'), true);
    assert.equal(hasDigestScope('repo:acme/web-app'), true);
    assert.equal(hasDigestScope('label:backend'), false);
    assert.equal(hasDigestScope(''), false);

    assert.equal(resolveDigestFilter({ digestFilter: 'org:acme', filter: 'org:other' }), 'org:acme');
    assert.equal(resolveDigestFilter({ digestFilter: '', filter: 'org:acme' }), 'org:acme');
    assert.equal(resolveDigestFilter({ digestFilter: '', filter: 'label:bug' }), '');
    assert.equal(resolveDigestFilter({ digestFilter: 'label:bug', filter: 'org:acme' }), '');
  });

  it('detects bots by GraphQL typename and common bot login patterns', () => {
    assert.equal(isBotAuthor({ __typename: 'Bot', login: 'custom' }), true);
    assert.equal(isBotAuthor({ __typename: 'User', login: 'dependabot' }), true);
    assert.equal(isBotAuthor({ __typename: 'User', login: 'renovate[bot]' }), true);
    assert.equal(isBotAuthor({ __typename: 'User', login: 'release-bot' }), true);
    assert.equal(isBotAuthor({ __typename: 'User', login: 'alice' }), false);
    assert.equal(isBotAuthor(null), false);
  });

  it('extracts ticket keys from titles and branches while ignoring tech acronyms', () => {
    assert.equal(extractTicket('APP-142: add pagination', 'main'), 'APP-142');
    assert.equal(extractTicket('Support UTF-8 and ISO-8601 in APP-99 parser', null), 'APP-99');
    assert.equal(extractTicket('Handle UTF-8 encoding with SHA-256', 'fix/utf-8'), null);
    assert.equal(extractTicket('Add dark mode tokens', 'feat/eng-4210-dark-mode'), 'ENG-4210');
    assert.equal(extractTicket('Bump version', 'fix-123'), null);
    assert.equal(extractTicket('Release prep', 'release-2026'), null);
  });
});

describe('fetchMergedDigest', () => {
  it('paginates, deduplicates, marks truncation, and normalizes merged PR nodes', async () => {
    const calls = [];
    const runner = async ({ variables }) => {
      calls.push(variables);
      if (!variables.after) {
        return {
          data: {
            rateLimit: { cost: 1, remaining: 4990 },
            search: {
              issueCount: 3,
              pageInfo: { hasNextPage: true, endCursor: 'CUR_1' },
              nodes: [
                {
                  id: 'PR_1',
                  number: 10,
                  title: 'APP-10: ship feature',
                  url: 'https://example.com/acme/web-app/pull/10',
                  headRefName: 'feat/app-10',
                  baseRefName: 'main',
                  mergedAt: '2026-12-17T14:00:00Z',
                  additions: 100,
                  deletions: 20,
                  changedFiles: 4,
                  repository: { nameWithOwner: 'acme/web-app', defaultBranchRef: { name: 'develop' } },
                  author: { __typename: 'User', login: 'alice', avatarUrl: null },
                  mergedBy: { login: 'bob' },
                  labels: { nodes: [{ name: 'feature' }] },
                },
              ],
            },
          },
        };
      }
      return {
        data: {
          rateLimit: { cost: 1, remaining: 4989 },
          search: {
            issueCount: 3,
            pageInfo: { hasNextPage: true, endCursor: 'CUR_2' },
            nodes: [
              {
                id: 'PR_1_DUP',
                number: 10,
                title: 'APP-10: ship feature',
                url: 'https://example.com/acme/web-app/pull/10',
                headRefName: 'feat/app-10',
                baseRefName: 'main',
                mergedAt: '2026-12-17T14:00:00Z',
                additions: 100,
                deletions: 20,
                changedFiles: 4,
                repository: { nameWithOwner: 'acme/web-app' },
                author: { __typename: 'User', login: 'alice', avatarUrl: null },
                mergedBy: { login: 'bob' },
                labels: { nodes: [{ name: 'feature' }] },
              },
              {
                id: 'PR_2',
                number: 11,
                title: 'chore(deps): bump foo',
                url: 'https://example.com/acme/api/pull/11',
                headRefName: 'dependabot/foo',
                baseRefName: 'main',
                mergedAt: '2026-12-17T16:00:00Z',
                additions: 2,
                deletions: 2,
                changedFiles: 1,
                repository: { nameWithOwner: 'acme/api', defaultBranchRef: { name: 'main' } },
                author: { __typename: 'Bot', login: 'dependabot', avatarUrl: null },
                mergedBy: { login: 'dependabot' },
                labels: { nodes: [] },
              },
            ],
          },
        },
      };
    };

    const res = await fetchMergedDigest('org:acme', {
      period: 'last-workday',
      maxPages: 2,
      runner,
      now: new Date(2026, 11, 18, 9, 0),
    });

    assert.equal(calls.length, 2);
    assert.match(calls[0].q, /is:pr is:merged archived:false .* merged:2026-12-17 org:acme/);
    assert.equal(calls[1].after, 'CUR_1');
    assert.equal(res.truncated, true);
    assert.equal(res.totalCount, 3);
    assert.equal(res.prs.length, 2);
    // Sorted newest mergedAt first
    assert.equal(res.prs[0].number, 11);
    assert.equal(res.prs[0].isBot, true);
    assert.equal(res.prs[0].isDefaultBranch, true);
    assert.equal(res.prs[1].number, 10);
    assert.equal(res.prs[1].isDefaultBranch, false); // baseRefName=main vs defaultBranch=develop
    assert.equal(res.prs[1].defaultBranch, 'develop');
    assert.equal(res.prs[1].ticket, 'APP-10');
    assert.equal(res.prs[1].mergedBy, 'bob');
    assert.deepEqual(res.prs[1].labels, ['feature']);
  });
});

describe('digest config & dashboard integration', () => {
  it('loads PRD_DIGEST_FILTER from env and validates digestFilter in settings updates', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-digcfg-'));
    try {
      const { config, warnings } = loadConfig({
        env: { PRD_HOME: dir, PRD_DIGEST_FILTER: 'org:acme' },
      });
      assert.equal(warnings.length, 0);
      assert.equal(config.digestFilter, 'org:acme');

      assert.deepEqual(validateSettingsUpdate({ digestFilter: '  org:acme  ' }), { digestFilter: 'org:acme' });
      assert.deepEqual(validateSettingsUpdate({ digestFilter: '' }), { digestFilter: '' });
      assert.throws(
        () => validateSettingsUpdate({ digestFilter: 'label:bug' }),
        (err) => err.statusCode === 400,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('caches digest per period, updates digestSummary, and clears cache on settings change', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-digdash-'));
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({}), 'utf8');

    let currentNow = new Date(2026, 11, 18, 9, 0).getTime();
    let fetchCalls = 0;

    const fetchMergedDigestMock = async (filter, { period }) => {
      fetchCalls += 1;
      return {
        period,
        from: '2026-12-17',
        to: '2026-12-17',
        filter,
        totalCount: 2,
        truncated: false,
        prs: [
          { id: '1', url: 'https://example.com/acme/web-app/pull/1', number: 1, title: 'APP-1: feat', repo: 'acme/web-app', author: 'alice', isBot: false, mergedAt: '2026-12-17T12:00:00Z', additions: 10, deletions: 2, labels: [], ticket: 'APP-1' },
          { id: '2', url: 'https://example.com/acme/web-app/pull/2', number: 2, title: 'bump', repo: 'acme/web-app', author: 'dependabot', isBot: true, mergedAt: '2026-12-17T11:00:00Z', additions: 1, deletions: 1, labels: [], ticket: null },
        ],
        fetchedAt: new Date(currentNow).toISOString(),
      };
    };

    const resolver = {
      listAvailable: (repos) => [...new Set(repos.filter((r) => r === 'acme/web-app'))],
      count: () => 1,
      invalidate: () => {},
    };

    try {
      const dash = createDashboard(
        { port: 4747, pollSeconds: 120, staleDays: 3, notify: false, filter: '', digestFilter: '', lang: 'en', following: [] },
        {
          fetchMergedDigest: fetchMergedDigestMock,
          fetchDashboardData: async () => ({ viewer: { login: 'alex' }, rateLimit: { cost: 1, remaining: 4999 }, mine: [], review: [], reReview: [], followingPrs: [] }),
          resolver,
          configFile,
          now: () => currentNow,
          digestTtlMs: 60_000,
          logger: { log() {}, error() {} },
        },
      );

      // Unconfigured initially
      const unconf = await dash.getDigest({ period: 'last-workday' });
      assert.equal(unconf.configured, false);
      assert.equal(fetchCalls, 0);

      // Invalid period throws 400
      await assert.rejects(() => dash.getDigest({ period: '1y' }), (e) => e.statusCode === 400);

      // Enable digestFilter via settings
      await dash.updateSettings({ digestFilter: 'org:acme' });
      const first = await dash.getDigest({ period: 'last-workday' });
      assert.equal(first.configured, true);
      assert.deepEqual(first.localRepos, ['acme/web-app']);
      assert.equal(dash.getState().digestSummary.humanCount, 1);
      assert.equal(dash.getState().digestSummary.botCount, 1);
      const callsAfterFirst = fetchCalls;

      // Second call within TTL uses cache
      await dash.getDigest({ period: 'last-workday' });
      assert.equal(fetchCalls, callsAfterFirst);

      // Explicit refresh bypasses cache
      await dash.refreshDigest({ period: 'last-workday' });
      assert.equal(fetchCalls, callsAfterFirst + 1);

      // Advancing past TTL refetches
      currentNow += 120_000;
      await dash.getDigest({ period: 'last-workday' });
      assert.equal(fetchCalls, callsAfterFirst + 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves demo digest for all periods and rejects invalid period', async () => {
    const demo = createDemoDashboard({ port: 4747, pollSeconds: 120, staleDays: 3, lang: 'en' });
    const d1 = await demo.getDigest({ period: 'last-workday' });
    assert.equal(d1.configured, true);
    assert.ok(d1.prs.some((p) => p.ticket === 'APP-142'));
    assert.ok(d1.prs.some((p) => p.isBot));
    const d7 = await demo.getDigest({ period: '7d' });
    assert.ok(d7.prs.length > d1.prs.length);
    await assert.rejects(() => demo.getDigest({ period: 'invalid' }), (e) => e.statusCode === 400);
  });
});

describe('HTTP digest endpoints', () => {
  let server;
  let port;
  let refreshedPeriod = null;

  function req({ method = 'GET', reqPath, headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
      const h = { ...headers };
      if (body !== null) h['Content-Length'] = Buffer.byteLength(body);
      const r = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: h }, (res) => {
        let out = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { out += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: out }));
      });
      r.on('error', reject);
      if (body !== null) r.write(body);
      r.end();
    });
  }

  before(async () => {
    const demo = createDemoDashboard({ port: 0, pollSeconds: 120, staleDays: 3, lang: 'en' });
    server = createServer({
      port: 0,
      getState: demo.getState,
      getDigest: demo.getDigest,
      refreshDigest: async ({ period }) => {
        refreshedPeriod = period;
        return demo.refreshDigest({ period });
      },
      summarizeDigest: demo.summarizeDigest,
      logger: { error() {} },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves GET /api/digest and validates period', async () => {
    const ok = await req({ reqPath: '/api/digest?period=today' });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).period, 'today');

    const bad = await req({ reqPath: '/api/digest?period=bogus' });
    assert.equal(bad.status, 400);
  });

  it('protects POST /api/digest/refresh against CSRF and refreshes on same-origin', async () => {
    const foreign = await req({
      method: 'POST',
      reqPath: '/api/digest/refresh',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: '7d' }),
    });
    assert.equal(foreign.status, 403);

    const same = await req({
      method: 'POST',
      reqPath: '/api/digest/refresh',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: '7d' }),
    });
    assert.equal(same.status, 200);
    assert.equal(refreshedPeriod, '7d');
  });

  it('protects POST /api/digest/summary against CSRF and returns AI summary on same-origin', async () => {
    const foreign = await req({
      method: 'POST',
      reqPath: '/api/digest/summary',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: 'last-workday', localOnly: false }),
    });
    assert.equal(foreign.status, 403);

    const same = await req({
      method: 'POST',
      reqPath: '/api/digest/summary',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: 'last-workday', localOnly: false }),
    });
    assert.equal(same.status, 200);
    const parsed = JSON.parse(same.body);
    assert.ok(parsed.summary?.paragraph);
    assert.equal(parsed.error, null);
  });
});

describe('digest AI summary generator', () => {
  it('builds prompt-injection-framed prompts and parses JSON, fenced JSON, and plain text', () => {
    const prompt = buildDigestPrompt({
      prs: [
        { repo: 'acme/web-app', number: 12, title: 'APP-12: Ship feature', author: 'alice', isBot: false, additions: 40, deletions: 5, ticket: 'APP-12', excerpt: 'Details here' },
        { repo: 'acme/web-app', number: 13, title: 'bump deps', author: 'dependabot', isBot: true, additions: 2, deletions: 2 },
      ],
      botsCount: 1,
      from: '2026-12-17',
      to: '2026-12-17',
      filter: 'org:acme',
      lang: 'fr',
    });
    assert.match(prompt, /<merged_prs>/);
    assert.match(prompt, /web-app#12/);
    assert.doesNotMatch(prompt, /web-app#13/);
    assert.match(prompt, /Bot PRs merged \(excluded from list\): 1/);

    const jsonRes = parseSummaryOutput('```json\n{"headline":"Titre","paragraph":"Résumé clair.","highlights":[{"topic":"API","detail":"Ajout pagination.","refs":["web-app#12"]}]}\n```');
    assert.equal(jsonRes.headline, 'Titre');
    assert.equal(jsonRes.paragraph, 'Résumé clair.');
    assert.equal(jsonRes.highlights.length, 1);
    assert.deepEqual(jsonRes.highlights[0].refs, ['web-app#12']);

    const plainRes = parseSummaryOutput('Simple fallback paragraph without JSON.');
    assert.equal(plainRes.headline, '');
    assert.equal(plainRes.paragraph, 'Simple fallback paragraph without JSON.');
    assert.deepEqual(plainRes.highlights, []);

    // Claude `--output-format json --json-schema` envelope
    const envelopeRes = parseSummaryOutput(JSON.stringify({
      type: 'result',
      structured_output: {
        headline: 'Envelope headline',
        paragraph: 'Summary with "quoted" term.',
        highlights: [{ topic: 'Auth', detail: 'Hardened OAuth.', refs: ['api#12'] }],
      },
    }));
    assert.equal(envelopeRes.headline, 'Envelope headline');
    assert.equal(envelopeRes.paragraph, 'Summary with "quoted" term.');
    assert.equal(envelopeRes.highlights.length, 1);

    // Recovery when a non-schema provider emits unescaped double quotes inside paragraph
    const brokenJson = '{"headline":"Titre","paragraph":"Alignement sur "acme" côté API.","highlights":[{"topic":"API","detail":"Correction auth.","refs":["web-app#12","api#9"]}]}';
    const recovered = parseSummaryOutput(brokenJson);
    assert.equal(recovered.headline, 'Titre');
    assert.equal(recovered.paragraph, 'Alignement sur "acme" côté API.');
    assert.equal(recovered.highlights.length, 1);
    assert.deepEqual(recovered.highlights[0].refs, ['web-app#12', 'api#9']);
  });

  it('builds locked-down CLI commands (tools disabled for claude, ask mode for agent) and classifies auth errors', () => {
    const claudeCmd = buildSummaryCliCommand('claude', {
      platform: 'linux',
      finder: (name) => (name === 'claude' ? '/usr/local/bin/claude' : null),
    });
    assert.equal(claudeCmd.command, '/usr/local/bin/claude');
    assert.ok(claudeCmd.args.includes('--tools'));
    assert.equal(claudeCmd.args[claudeCmd.args.indexOf('--tools') + 1], '');
    assert.ok(claudeCmd.args.includes('--json-schema'));
    assert.equal(claudeCmd.args[claudeCmd.args.indexOf('--output-format') + 1], 'json');
    assert.ok(!claudeCmd.args.includes('--dangerously-skip-permissions'));

    const agentCmd = buildSummaryCliCommand('agent', {
      platform: 'linux',
      finder: (name) => (name === 'agent' ? '/usr/local/bin/agent' : null),
    });
    assert.equal(agentCmd.command, '/usr/local/bin/agent');
    assert.ok(agentCmd.args.includes('--mode'));
    assert.equal(agentCmd.args[agentCmd.args.indexOf('--mode') + 1], 'ask');

    const authErr = classifyAiError('claude', 'Failed to authenticate: OAuth session expired');
    assert.equal(authErr.code, 'ai-auth');
    assert.match(authErr.message, /claude auth login/);
  });

  it('caches AI summaries on disk and bypasses cache on force=true', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prd-digai-'));
    let calls = 0;
    const runner = async () => {
      calls += 1;
      return JSON.stringify({
        headline: `Headline #${calls}`,
        paragraph: `Editorial summary #${calls}.`,
        highlights: [],
      });
    };
    const prs = [
      { repo: 'acme/web-app', number: 1, title: 'Fix bug', author: 'alice', isBot: false, additions: 5, deletions: 2 },
    ];
    try {
      const summarizer = createDigestSummarizer({ dataDir: dir, runner });
      const first = await summarizer.summarize({
        prs, botsCount: 0, from: '2026-12-17', to: '2026-12-17', filter: 'org:acme', localOnly: false, lang: 'en', provider: 'claude',
      });
      assert.equal(calls, 1);
      assert.equal(first.cached, false);
      assert.equal(first.headline, 'Headline #1');

      const second = await summarizer.summarize({
        prs, botsCount: 0, from: '2026-12-17', to: '2026-12-17', filter: 'org:acme', localOnly: false, lang: 'en', provider: 'claude',
      });
      assert.equal(calls, 1);
      assert.equal(second.cached, true);
      assert.equal(second.headline, 'Headline #1');

      const forced = await summarizer.summarize({
        prs, botsCount: 0, from: '2026-12-17', to: '2026-12-17', filter: 'org:acme', localOnly: false, lang: 'en', provider: 'claude', force: true,
      });
      assert.equal(calls, 2);
      assert.equal(forced.cached, false);
      assert.equal(forced.headline, 'Headline #2');

      assert.deepEqual(validateSettingsUpdate({ digestAi: 'claude' }), { digestAi: 'claude' });
      assert.throws(() => validateSettingsUpdate({ digestAi: 'unknown' }), (e) => e.statusCode === 400);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
