import { AuditError } from './errors.js';

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i;

/**
 * Turn user input into an absolute http(s) URL.
 * "example.com" -> "https://example.com/", "localhost:3000" -> "http://localhost:3000/".
 */
export function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new AuditError('A URL is required.');
  }
  let raw = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    raw = `${LOCAL_HOST.test(raw) ? 'http' : 'https'}://${raw}`;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new AuditError(`"${input}" is not a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AuditError(`Unsupported protocol "${url.protocol}" - only http and https are supported.`);
  }
  return url.href;
}

/** Resolve `href` against `base`; returns a URL or null when it cannot be parsed. */
export function resolveUrl(href, base) {
  if (!href) return null;
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'n/a';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function plural(n, singular, pluralForm = `${singular}s`) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

export function truncate(str, max = 80) {
  const s = String(str);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function collapseWhitespace(str) {
  return String(str ?? '').replace(/\s+/g, ' ').trim();
}

export function unique(items) {
  return [...new Set(items)];
}

/** Cap a list for display, adding an "...and N more" entry. */
export function limitList(items, max = 5) {
  if (items.length <= max) return items;
  return [...items.slice(0, max), `...and ${items.length - max} more`];
}

/** Run `fn` over `items` with at most `limit` in flight. Preserves order. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Minimal robots.txt parser: user-agent groups and sitemap URLs. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'sitemap') {
      sitemaps.push(value);
    } else if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    } else if (current && (key === 'allow' || key === 'disallow')) {
      current.rules.push({ type: key, path: value });
    }
    lastWasAgent = false;
  }
  return { groups, sitemaps };
}
