import { performance } from 'node:perf_hooks';
import { AuditError } from './errors.js';

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

const ERROR_HINTS = {
  ENOTFOUND: 'the domain could not be resolved (DNS lookup failed)',
  EAI_AGAIN: 'DNS lookup failed temporarily',
  ECONNREFUSED: 'the connection was refused',
  ECONNRESET: 'the connection was reset by the server',
  ETIMEDOUT: 'the connection timed out',
  EHOSTUNREACH: 'the host is unreachable',
  CERT_HAS_EXPIRED: 'the TLS certificate has expired',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'the TLS certificate is self-signed',
  SELF_SIGNED_CERT_IN_CHAIN: 'the TLS certificate chain contains a self-signed certificate',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'the TLS certificate chain could not be verified',
  ERR_TLS_CERT_ALTNAME_INVALID: 'the TLS certificate does not match the hostname',
};

function toAuditError(err, url, timeout) {
  if (err instanceof AuditError) return err;
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return new AuditError(`Request to ${url} timed out after ${timeout} ms.`);
  }
  const code = err?.cause?.code || err?.code;
  const reason = ERROR_HINTS[code] || err?.cause?.message || err?.message || 'unknown error';
  return new AuditError(`Could not fetch ${url}: ${reason}${code ? ` (${code})` : ''}.`);
}

async function readBody(res, maxBytes) {
  const reader = res.body?.getReader();
  if (!reader) return { body: '', bytes: 0, truncated: false };
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.length;
    if (bytes > maxBytes) {
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return { body: Buffer.concat(chunks).toString('utf8'), bytes, truncated };
}

/**
 * HTTP request that follows redirects manually so the chain can be inspected.
 * Throws AuditError when the host cannot be reached.
 */
export async function request(url, opts = {}) {
  const {
    timeout = 15000,
    userAgent,
    headers = {},
    maxRedirects = 10,
    maxBytes = 5 * 1024 * 1024,
    method = 'GET',
    readBody: wantBody = true,
  } = opts;

  const redirects = [];
  const started = performance.now();
  let current = url;

  for (let hop = 0; ; hop++) {
    const hopStart = performance.now();
    try {
      const res = await fetch(current, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
        headers: {
          ...(userAgent ? { 'user-agent': userAgent } : {}),
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          ...headers,
        },
      });
      const ttfb = performance.now() - hopStart;
      const location = res.headers.get('location');

      if (REDIRECT_CODES.has(res.status) && location) {
        await res.body?.cancel().catch(() => {});
        if (hop >= maxRedirects) {
          throw new AuditError(`Too many redirects (more than ${maxRedirects}) starting at ${url}.`);
        }
        const next = new URL(location, current).href;
        redirects.push({ from: current, to: next, status: res.status });
        current = next;
        continue;
      }

      let payload = { body: '', bytes: 0, truncated: false };
      if (wantBody && method !== 'HEAD') {
        payload = await readBody(res, maxBytes);
      } else {
        await res.body?.cancel().catch(() => {});
      }

      const responseHeaders = Object.fromEntries(res.headers.entries());
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      return {
        url,
        finalUrl: current,
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
        setCookies,
        redirects,
        timing: {
          ttfb: Math.round(ttfb),
          total: Math.round(performance.now() - started),
        },
        ...payload,
      };
    } catch (err) {
      throw toAuditError(err, current, timeout);
    }
  }
}
