import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { audit, AuditError } from '../src/index.js';
import { startServer } from './helpers/server.js';

let server;
before(async () => {
  server = await startServer();
});
after(() => server.close());

const find = (report, id) => report.categories.flatMap((c) => c.checks).find((c) => c.id === id);

describe('audit() on a well built page', () => {
  test('passes the core SEO and accessibility checks', async () => {
    const report = await audit(`${server.url}/good`);
    for (const id of ['title', 'meta-description', 'h1', 'canonical', 'viewport', 'html-lang', 'image-alt', 'form-labels', 'robots-txt', 'sitemap', 'favicon']) {
      assert.equal(find(report, id).status, 'pass', `${id}: ${find(report, id).message}`);
    }
    assert.equal(report.response.status, 200);
    assert.ok(report.score > 50);
    assert.match(report.grade, /[A-F]/);
  });

  test('plain HTTP is flagged and TLS checks are not applicable', async () => {
    const report = await audit(`${server.url}/good`);
    assert.equal(find(report, 'https').status, 'fail');
    assert.equal(find(report, 'hsts').status, 'info');
    assert.equal(find(report, 'tls-certificate').status, 'info');
  });
});

describe('audit() on a flawed page', () => {
  let report;
  before(async () => {
    report = await audit(`${server.url}/bad`);
  });

  test('detects SEO problems', () => {
    assert.equal(find(report, 'title').status, 'warn');
    assert.equal(find(report, 'meta-description').status, 'fail');
    assert.equal(find(report, 'h1').status, 'warn');
    assert.equal(find(report, 'heading-order').status, 'warn');
    assert.equal(find(report, 'link-text').status, 'warn');
  });

  test('detects accessibility problems', () => {
    assert.equal(find(report, 'html-lang').status, 'fail');
    assert.equal(find(report, 'image-alt').status, 'fail');
    assert.equal(find(report, 'form-labels').status, 'fail');
    assert.equal(find(report, 'link-names').status, 'fail');
    assert.equal(find(report, 'zoom').status, 'fail');
    assert.equal(find(report, 'duplicate-ids').status, 'warn');
  });

  test('detects security and performance problems', () => {
    assert.equal(find(report, 'csp').status, 'fail');
    assert.equal(find(report, 'info-disclosure').status, 'warn');
    assert.equal(find(report, 'cookies').status, 'warn');
    assert.equal(find(report, 'render-blocking').status, 'warn');
  });

  test('scores lower than the good page', async () => {
    const good = await audit(`${server.url}/good`);
    assert.ok(report.score < good.score, `${report.score} should be < ${good.score}`);
  });
});

describe('audit() options and edge cases', () => {
  test('follows redirects and records them', async () => {
    const report = await audit(`${server.url}/redirect`);
    assert.equal(report.finalUrl, `${server.url}/good`);
    assert.equal(report.response.redirects, 1);
  });

  test('--only limits categories, --skip limits checks', async () => {
    const report = await audit(`${server.url}/good`, { only: ['seo'], skip: ['favicon'] });
    assert.deepEqual(report.categories.map((c) => c.id), ['seo']);
    assert.equal(find(report, 'favicon'), undefined);
  });

  test('rejects unknown categories', async () => {
    await assert.rejects(audit(`${server.url}/good`, { only: ['nope'] }), AuditError);
  });

  test('non-HTML responses skip HTML checks instead of failing them', async () => {
    const report = await audit(`${server.url}/json`);
    assert.equal(find(report, 'title').status, 'info');
    assert.equal(find(report, 'html-lang').status, 'info');
  });

  test('reports a non-2xx status as a failure', async () => {
    const report = await audit(`${server.url}/missing`);
    assert.equal(find(report, 'status-code').status, 'fail');
  });

  test('unreachable hosts raise AuditError', async () => {
    await assert.rejects(audit('http://127.0.0.1:1', { timeout: 2000 }), AuditError);
  });

  test('broken link check finds 404s', async () => {
    const report = await audit(`${server.url}/bad`, { only: ['links'] });
    const links = find(report, 'broken-links');
    assert.equal(links.status, 'fail');
    assert.ok(links.details.some((d) => d.includes('/x')));
  });

  test('links category is opt-in', async () => {
    const report = await audit(`${server.url}/good`);
    assert.ok(!report.categories.some((c) => c.id === 'links'));
    const withLinks = await audit(`${server.url}/good`, { checkLinks: true });
    assert.ok(withLinks.categories.some((c) => c.id === 'links'));
  });
});
