import { request } from '../fetcher.js';
import { limitList, resolveUrl } from '../util.js';
import { fail, info, pass, warn } from './helpers.js';

const isHttps = (ctx) => new URL(ctx.finalUrl).protocol === 'https:';
const notApplicable = () => info('Not applicable - the page was served over plain HTTP.');

function sameSite(host, pageHost) {
  return host === pageHost || host.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${host}`);
}

export default {
  id: 'security',
  title: 'Security',
  checks: [
    {
      id: 'https',
      title: 'HTTPS',
      weight: 3,
      run(ctx) {
        if (isHttps(ctx)) return pass('Page is served over HTTPS');
        return fail('Page is served over plain HTTP.', 'Serve the site over HTTPS (free certificates are available from Let\'s Encrypt).');
      },
    },
    {
      id: 'http-redirect',
      title: 'HTTP to HTTPS redirect',
      weight: 2,
      async run(ctx) {
        if (!isHttps(ctx)) return notApplicable();
        const target = `http://${new URL(ctx.finalUrl).host}/`;
        try {
          const res = await request(target, { ...ctx.requestOptions, timeout: 6000, readBody: false });
          if (new URL(res.finalUrl).protocol === 'https:') return pass('http:// requests are redirected to https://');
          return fail('http:// does not redirect to https://.', 'Redirect all HTTP traffic to HTTPS with a 301.');
        } catch {
          return info('Port 80 is not reachable, so there is no insecure entry point.');
        }
      },
    },
    {
      id: 'tls-certificate',
      title: 'TLS certificate',
      weight: 3,
      async run(ctx) {
        if (!isHttps(ctx)) return notApplicable();
        const tlsInfo = await ctx.getTlsInfo();
        const { daysRemaining, authorized, authorizationError, issuer } = tlsInfo;
        if (!authorized) {
          return fail(`Certificate is not trusted: ${authorizationError}.`, 'Install a valid certificate from a trusted CA, including intermediates.');
        }
        if (daysRemaining !== null && daysRemaining < 0) {
          return fail(`Certificate expired ${-daysRemaining} day(s) ago.`, 'Renew the certificate immediately.');
        }
        if (daysRemaining !== null && daysRemaining < 14) {
          return fail(`Certificate expires in ${daysRemaining} day(s).`, 'Renew now and set up automatic renewal.');
        }
        if (daysRemaining !== null && daysRemaining < 30) {
          return warn(`Certificate expires in ${daysRemaining} days.`, 'Renew soon and enable automatic renewal.');
        }
        return pass(`Valid for ${daysRemaining} more days (issuer: ${issuer ?? 'unknown'})`);
      },
    },
    {
      id: 'tls-protocol',
      title: 'TLS protocol version',
      weight: 2,
      async run(ctx) {
        if (!isHttps(ctx)) return notApplicable();
        const { protocol } = await ctx.getTlsInfo();
        if (protocol === 'TLSv1.3' || protocol === 'TLSv1.2') return pass(`Negotiated ${protocol}`);
        return fail(`Negotiated ${protocol ?? 'unknown protocol'}.`, 'Disable TLS 1.0/1.1 and enable TLS 1.2 and 1.3.');
      },
    },
    {
      id: 'hsts',
      title: 'Strict-Transport-Security (HSTS)',
      weight: 2,
      run(ctx) {
        if (!isHttps(ctx)) return notApplicable();
        const value = ctx.response.headers['strict-transport-security'];
        if (!value) {
          return fail('HSTS header is missing.', 'Send "Strict-Transport-Security: max-age=31536000; includeSubDomains".');
        }
        const maxAge = Number(/max-age=(\d+)/i.exec(value)?.[1] ?? 0);
        if (maxAge < 15_552_000) {
          return warn(`HSTS max-age is only ${maxAge}s.`, 'Use a max-age of at least 15552000 (6 months); 31536000 (1 year) is recommended.');
        }
        return pass(value);
      },
    },
    {
      id: 'csp',
      title: 'Content-Security-Policy',
      weight: 2,
      run({ response }) {
        const csp = response.headers['content-security-policy'];
        if (!csp) {
          return fail('Content-Security-Policy header is missing.', 'Add a CSP to mitigate XSS and data-injection attacks.');
        }
        const weak = [];
        if (/'unsafe-inline'/.test(csp)) weak.push("'unsafe-inline'");
        if (/'unsafe-eval'/.test(csp)) weak.push("'unsafe-eval'");
        if (/(?:default|script)-src[^;]*(?:^|\s)\*(?:\s|;|$)/.test(csp)) weak.push('wildcard source (*)');
        if (weak.length) {
          return warn(`CSP is present but allows ${weak.join(', ')}.`, 'Tighten the policy: prefer nonces/hashes over unsafe-inline and avoid wildcards.');
        }
        return pass('CSP is present');
      },
    },
    {
      id: 'x-content-type-options',
      title: 'X-Content-Type-Options',
      weight: 1,
      run({ response }) {
        const v = (response.headers['x-content-type-options'] || '').toLowerCase();
        if (v.includes('nosniff')) return pass('nosniff');
        return fail('X-Content-Type-Options: nosniff is missing.', 'Send "X-Content-Type-Options: nosniff" to stop MIME sniffing.');
      },
    },
    {
      id: 'clickjacking',
      title: 'Clickjacking protection',
      weight: 1,
      run({ response }) {
        const xfo = response.headers['x-frame-options'];
        const csp = response.headers['content-security-policy'] || '';
        if (xfo) return pass(`X-Frame-Options: ${xfo}`);
        if (/frame-ancestors/i.test(csp)) return pass('CSP frame-ancestors is set');
        return fail('Neither X-Frame-Options nor CSP frame-ancestors is set.', 'Send "X-Frame-Options: SAMEORIGIN" or a CSP "frame-ancestors" directive.');
      },
    },
    {
      id: 'referrer-policy',
      title: 'Referrer-Policy',
      weight: 1,
      run({ response, $, isHtml }) {
        const value = response.headers['referrer-policy'] || (isHtml ? $('meta[name="referrer" i]').attr('content') : '');
        if (!value) return warn('Referrer-Policy is not set.', 'Send "Referrer-Policy: strict-origin-when-cross-origin".');
        if (/unsafe-url/i.test(value)) return warn('Referrer-Policy "unsafe-url" leaks full URLs.', 'Use strict-origin-when-cross-origin or stricter.');
        return pass(value);
      },
    },
    {
      id: 'permissions-policy',
      title: 'Permissions-Policy',
      weight: 0.5,
      run({ response }) {
        const v = response.headers['permissions-policy'] || response.headers['feature-policy'];
        if (!v) return warn('Permissions-Policy is not set.', 'Restrict powerful browser features, e.g. "Permissions-Policy: camera=(), microphone=(), geolocation=()".');
        return pass('Permissions-Policy is set');
      },
    },
    {
      id: 'info-disclosure',
      title: 'Server information disclosure',
      weight: 1,
      run({ response }) {
        const h = response.headers;
        const leaks = [];
        if (h['x-powered-by']) leaks.push(`X-Powered-By: ${h['x-powered-by']}`);
        if (h['server'] && /\d+\.\d+/.test(h['server'])) leaks.push(`Server: ${h['server']}`);
        if (h['x-aspnet-version']) leaks.push(`X-AspNet-Version: ${h['x-aspnet-version']}`);
        if (h['x-aspnetmvc-version']) leaks.push(`X-AspNetMvc-Version: ${h['x-aspnetmvc-version']}`);
        if (leaks.length) {
          return warn('Response headers reveal technology versions.', 'Remove or genericise these headers to make fingerprinting harder.', { details: leaks });
        }
        return pass('No version information exposed in headers');
      },
    },
    {
      id: 'cookies',
      title: 'Cookie flags',
      weight: 1,
      run(ctx) {
        const cookies = ctx.response.setCookies;
        if (!cookies.length) return info('No cookies set on this response.');
        const https = isHttps(ctx);
        const problems = [];
        for (const raw of cookies) {
          const [pair, ...attrs] = raw.split(';').map((s) => s.trim().toLowerCase());
          const name = pair.split('=')[0];
          const missing = [];
          if (https && !attrs.includes('secure')) missing.push('Secure');
          if (!attrs.includes('httponly')) missing.push('HttpOnly');
          if (!attrs.some((a) => a.startsWith('samesite'))) missing.push('SameSite');
          if (missing.length) problems.push(`${name}: missing ${missing.join(', ')}`);
        }
        if (problems.length) {
          return warn(`${problems.length} of ${cookies.length} cookie(s) lack security flags.`, 'Set Secure, HttpOnly and SameSite on cookies (HttpOnly may be skipped for cookies JavaScript must read).', {
            details: limitList(problems),
          });
        }
        return pass(`${cookies.length} cookie(s) with Secure/HttpOnly/SameSite`);
      },
    },
    {
      id: 'mixed-content',
      title: 'Mixed content',
      weight: 2,
      requiresHtml: true,
      run(ctx) {
        if (!isHttps(ctx)) return notApplicable();
        const insecure = (selector, attr) =>
          ctx
            .$(selector)
            .map((_, el) => ctx.$(el).attr(attr))
            .get()
            .filter((v) => /^http:\/\//i.test(v || ''));
        const active = [
          ...insecure('script[src]', 'src'),
          ...insecure('link[rel="stylesheet"][href]', 'href'),
          ...insecure('iframe[src]', 'src'),
        ];
        const passive = [...insecure('img[src]', 'src'), ...insecure('audio[src],video[src],source[src]', 'src')];
        if (active.length) {
          return fail(`${active.length} insecure script/style/iframe resource(s) on an HTTPS page.`, 'Load all resources over https://; browsers block active mixed content.', {
            details: limitList(active),
          });
        }
        if (passive.length) {
          return warn(`${passive.length} insecure image/media resource(s) on an HTTPS page.`, 'Load all resources over https://.', {
            details: limitList(passive),
          });
        }
        return pass('No mixed content found');
      },
    },
    {
      id: 'sri',
      title: 'Subresource Integrity',
      weight: 0.5,
      requiresHtml: true,
      run(ctx) {
        const pageHost = new URL(ctx.finalUrl).hostname;
        const missing = [];
        ctx.$('script[src], link[rel="stylesheet"][href]').each((_, el) => {
          const $el = ctx.$(el);
          const src = $el.attr('src') || $el.attr('href');
          const url = resolveUrl(src, ctx.finalUrl);
          if (url && /^https?:$/.test(url.protocol) && !sameSite(url.hostname, pageHost) && !$el.attr('integrity')) {
            missing.push(url.href);
          }
        });
        if (missing.length) {
          return warn(`${missing.length} third-party resource(s) lack an integrity attribute.`, 'Add integrity="sha384-..." and crossorigin="anonymous" to static third-party scripts/styles.', {
            details: limitList(missing),
          });
        }
        return pass('No third-party scripts or styles without SRI');
      },
    },
    {
      id: 'security-txt',
      title: 'security.txt',
      weight: 0.5,
      async run(ctx) {
        const res = await ctx.fetchResource(`${ctx.origin}/.well-known/security.txt`);
        if (res && res.status === 200 && /contact:/i.test(res.body)) return pass('/.well-known/security.txt found');
        return info('No /.well-known/security.txt (recommended so researchers know how to report issues).');
      },
    },
  ],
};
