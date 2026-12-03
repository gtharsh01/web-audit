import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AuditError } from '../src/errors.js';
import { countStatuses, gradeFor, scoreResults } from '../src/score.js';
import { formatBytes, limitList, mapLimit, normalizeUrl, parseRobots } from '../src/util.js';

describe('normalizeUrl', () => {
  test('adds https to bare domains', () => {
    assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  });
  test('uses http for localhost', () => {
    assert.equal(normalizeUrl('localhost:3000'), 'http://localhost:3000/');
    assert.equal(normalizeUrl('127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x');
  });
  test('keeps explicit schemes', () => {
    assert.equal(normalizeUrl('http://example.com/a?b=1'), 'http://example.com/a?b=1');
  });
  test('rejects bad input', () => {
    assert.throws(() => normalizeUrl(''), AuditError);
    assert.throws(() => normalizeUrl('ftp://example.com'), AuditError);
    assert.throws(() => normalizeUrl('http://'), AuditError);
  });
});

describe('scoring', () => {
  test('weights results and ignores info', () => {
    const score = scoreResults([
      { status: 'pass', weight: 3 },
      { status: 'fail', weight: 1 },
      { status: 'info', weight: 10 },
    ]);
    assert.equal(score, 75);
  });
  test('warn counts as half', () => {
    assert.equal(scoreResults([{ status: 'warn' }]), 50);
  });
  test('returns null with nothing scorable', () => {
    assert.equal(scoreResults([{ status: 'info' }]), null);
  });
  test('grades', () => {
    assert.deepEqual([95, 85, 75, 65, 10, null].map(gradeFor), ['A', 'B', 'C', 'D', 'F', '-']);
  });
  test('countStatuses', () => {
    assert.deepEqual(countStatuses([{ status: 'pass' }, { status: 'pass' }, { status: 'fail' }]), { pass: 2, warn: 0, fail: 1, info: 0 });
  });
});

describe('helpers', () => {
  test('formatBytes', () => {
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
  });
  test('limitList', () => {
    assert.deepEqual(limitList([1, 2, 3], 2), [1, 2, '...and 1 more']);
    assert.deepEqual(limitList([1, 2], 2), [1, 2]);
  });
  test('mapLimit preserves order and respects the limit', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
    assert.ok(peak <= 2);
  });
  test('parseRobots', () => {
    const r = parseRobots('User-agent: *\nDisallow: /private # hi\n\nUser-agent: bot\nAllow: /\nSitemap: https://x.com/s.xml');
    assert.equal(r.groups.length, 2);
    assert.deepEqual(r.groups[0].rules, [{ type: 'disallow', path: '/private' }]);
    assert.deepEqual(r.sitemaps, ['https://x.com/s.xml']);
  });
});
