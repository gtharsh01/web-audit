import { request } from '../fetcher.js';
import { limitList, mapLimit, resolveUrl, unique } from '../util.js';
import { fail, info, pass } from './helpers.js';

// Statuses that usually mean "bots are not welcome" rather than "link is dead".
const INCONCLUSIVE = new Set([401, 403, 429, 999]);

async function probe(url, ctx) {
  const opts = { ...ctx.requestOptions, timeout: ctx.options.linkTimeout, readBody: false };
  try {
    let res = await request(url, { ...opts, method: 'HEAD' });
    if ([400, 403, 405, 501].includes(res.status)) res = await request(url, { ...opts, method: 'GET' });
    return { url, status: res.status };
  } catch {
    try {
      const res = await request(url, { ...opts, method: 'GET' });
      return { url, status: res.status };
    } catch (err) {
      return { url, status: 0, error: err.message };
    }
  }
}

export default {
  id: 'links',
  title: 'Links',
  optIn: true,
  checks: [
    {
      id: 'broken-links',
      title: 'Broken links',
      weight: 3,
      requiresHtml: true,
      async run(ctx) {
        const found = ctx
          .$('a[href]')
          .map((_, el) => resolveUrl(ctx.$(el).attr('href'), ctx.finalUrl))
          .get()
          .filter((u) => u && /^https?:$/.test(u.protocol))
          .map((u) => {
            u.hash = '';
            return u.href;
          });
        const urls = unique(found);
        if (!urls.length) return info('No http(s) links found on the page.');

        const checked = urls.slice(0, ctx.options.maxLinks);
        const results = await mapLimit(checked, 6, (u) => probe(u, ctx));
        const broken = results.filter((r) => (r.status === 0 || r.status >= 400) && !INCONCLUSIVE.has(r.status));
        const scope = urls.length > checked.length ? `${checked.length} of ${urls.length} unique` : `${checked.length}`;

        if (broken.length) {
          return fail(`${broken.length} of ${scope} link(s) are broken.`, 'Fix or remove dead links; they hurt user experience and SEO.', {
            details: limitList(broken.map((r) => `${r.status || 'ERR'} ${r.url}`), 10),
          });
        }
        return pass(`All ${scope} checked link(s) responded`);
      },
    },
  ],
};
