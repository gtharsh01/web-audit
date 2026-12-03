import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { run } from '../src/cli.js';
import { renderHtml, renderJson, audit } from '../src/index.js';
import { startServer } from './helpers/server.js';

let server;
before(async () => {
  server = await startServer();
});
after(() => server.close());

function capture() {
  const buf = { out: '', err: '' };
  return {
    buf,
    io: {
      stdout: { write: (s) => (buf.out += s), isTTY: false },
      stderr: { write: (s) => (buf.err += s), isTTY: false },
      env: {},
    },
  };
}

describe('cli', () => {
  test('--help and --version exit 0', async () => {
    const a = capture();
    assert.equal(await run(['--help'], a.io), 0);
    assert.match(a.buf.out, /Usage/);
    const b = capture();
    assert.equal(await run(['--version'], b.io), 0);
    assert.match(b.buf.out, /^\d+\.\d+\.\d+/);
  });

  test('missing URL and unknown flags exit 2', async () => {
    assert.equal(await run([], capture().io), 2);
    assert.equal(await run(['--bogus', 'x.com'], capture().io), 2);
    assert.equal(await run(['x.com', '--format', 'pdf'], capture().io), 2);
  });

  test('console output contains the score and categories', async () => {
    const { buf, io } = capture();
    assert.equal(await run([`${server.url}/good`], io), 0);
    assert.match(buf.out, /Overall score/);
    assert.match(buf.out, /Security/);
  });

  test('json output is valid and parseable', async () => {
    const { buf, io } = capture();
    assert.equal(await run([`${server.url}/good`, '-f', 'json'], io), 0);
    const parsed = JSON.parse(buf.out);
    assert.equal(parsed.tool.name, 'web-audit');
    assert.ok(Array.isArray(parsed.categories));
  });

  test('--threshold makes the exit code 1 for a poor page', async () => {
    const { buf, io } = capture();
    assert.equal(await run([`${server.url}/bad`, '-f', 'json', '-t', '100'], io), 1);
    assert.match(buf.err, /below threshold/);
  });

  test('an unreachable URL exits 2 without throwing', async () => {
    const { buf, io } = capture();
    assert.equal(await run(['http://127.0.0.1:1', '--timeout', '2000'], io), 2);
    assert.match(buf.err, /Error:/);
  });

  test('html output is written to the --output file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-audit-'));
    try {
      const file = join(dir, 'report.html');
      const { io } = capture();
      assert.equal(await run([`${server.url}/good`, '-f', 'html', '-o', file], io), 0);
      const html = readFileSync(file, 'utf8');
      assert.match(html, /<!doctype html>/);
      assert.match(html, /Overall score/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('reporters', () => {
  test('html escapes page-derived content', async () => {
    const report = await audit(`${server.url}/good`);
    report.categories[0].checks[0].message = '<script>alert(1)</script>';
    const html = renderHtml([report]);
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;'));
  });

  test('json: one report is an object, several are an array', async () => {
    const report = await audit(`${server.url}/good`, { only: ['seo'] });
    assert.ok(!Array.isArray(JSON.parse(renderJson([report]))));
    assert.ok(Array.isArray(JSON.parse(renderJson([report, report]))));
  });
});
