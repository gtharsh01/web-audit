import { performance } from 'node:perf_hooks';
import * as cheerio from 'cheerio';
import { categories } from './checks/index.js';
import { AuditError } from './errors.js';
import { request } from './fetcher.js';
import { countStatuses, gradeFor, scoreResults } from './score.js';
import { getTlsInfo } from './tls.js';
import { normalizeUrl } from './util.js';
import { NAME, VERSION } from './version.js';

export const DEFAULT_OPTIONS = {
  timeout: 15000,
  linkTimeout: 8000,
  maxLinks: 50,
  checkLinks: false,
  userAgent: `Mozilla/5.0 (compatible; ${NAME}/${VERSION})`,
  headers: {},
  only: [], // category ids; empty = all default categories
  skip: [], // check ids to skip
};

function selectCategories(opts) {
  const only = new Set(opts.only.map((s) => s.toLowerCase()));
  const known = new Set(categories.map((c) => c.id));
  for (const id of only) {
    if (!known.has(id)) {
      throw new AuditError(`Unknown category "${id}". Available: ${[...known].join(', ')}.`);
    }
  }
  return categories.filter((c) => {
    if (only.size) return only.has(c.id);
    if (c.optIn) return c.id === 'links' && opts.checkLinks;
    return true;
  });
}

function createContext(response, opts) {
  const finalUrl = response.finalUrl;
  const parsed = new URL(finalUrl);
  const contentType = response.headers['content-type'] || '';
  const isHtml = /text\/html|application\/xhtml/i.test(contentType) || (!contentType && /<html[\s>]/i.test(response.body));
  const requestOptions = { userAgent: opts.userAgent, headers: opts.headers, timeout: opts.timeout };

  const resourceCache = new Map();
  let tlsPromise;

  return {
    url: response.url,
    finalUrl,
    origin: parsed.origin,
    hostname: parsed.hostname,
    response,
    isHtml,
    $: cheerio.load(isHtml ? response.body : ''),
    options: opts,
    requestOptions,
    /** Fetch a secondary resource (robots.txt, sitemap...) once; null when unreachable. */
    fetchResource(url) {
      if (!resourceCache.has(url)) {
        resourceCache.set(
          url,
          request(url, { ...requestOptions, timeout: 8000, maxBytes: 1024 * 1024 }).catch(() => null),
        );
      }
      return resourceCache.get(url);
    },
    getTlsInfo() {
      tlsPromise ??= getTlsInfo(parsed.hostname, Number(parsed.port) || 443);
      return tlsPromise;
    },
  };
}

async function runCheck(category, check, ctx) {
  const base = { id: check.id, category: category.id, title: check.title, weight: check.weight ?? 1 };
  if (check.requiresHtml && !ctx.isHtml) {
    return { ...base, status: 'info', message: 'Skipped - the response is not an HTML document.' };
  }
  try {
    return { ...base, ...(await check.run(ctx)) };
  } catch (err) {
    return { ...base, status: 'info', message: `Check could not complete: ${err.message}` };
  }
}

/**
 * Audit a single URL.
 * @param {string} input URL or bare domain
 * @param {Partial<typeof DEFAULT_OPTIONS>} [options]
 */
export async function audit(input, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options, headers: { ...options.headers } };
  const url = normalizeUrl(input);
  const selected = selectCategories(opts);
  const skip = new Set(opts.skip.map((s) => s.toLowerCase()));

  const started = performance.now();
  const response = await request(url, opts);
  const ctx = createContext(response, opts);

  const tasks = [];
  for (const category of selected) {
    for (const check of category.checks) {
      if (!skip.has(check.id)) tasks.push(runCheck(category, check, ctx));
    }
  }
  const results = await Promise.all(tasks);

  const categoryReports = selected.map((category) => {
    const checks = results.filter((r) => r.category === category.id);
    const score = scoreResults(checks);
    return { id: category.id, title: category.title, score, grade: gradeFor(score), counts: countStatuses(checks), checks };
  });

  const scored = categoryReports.filter((c) => c.score !== null);
  const score = scored.length ? Math.round(scored.reduce((sum, c) => sum + c.score, 0) / scored.length) : null;

  return {
    tool: { name: NAME, version: VERSION },
    url,
    finalUrl: response.finalUrl,
    generatedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    response: {
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers['content-type'] || null,
      bytes: response.bytes,
      ttfbMs: response.timing.ttfb,
      totalMs: response.timing.total,
      redirects: response.redirects.length,
    },
    score,
    grade: gradeFor(score),
    summary: countStatuses(results),
    categories: categoryReports,
  };
}
