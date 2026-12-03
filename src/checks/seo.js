import { collapseWhitespace, limitList, parseRobots, resolveUrl, truncate } from '../util.js';
import { fail, info, pass, warn } from './helpers.js';

const GENERIC_LINK_TEXT = new Set([
  'click here',
  'here',
  'read more',
  'more',
  'learn more',
  'link',
  'this',
  'click',
]);

export default {
  id: 'seo',
  title: 'SEO',
  checks: [
    {
      id: 'status-code',
      title: 'HTTP status',
      weight: 3,
      run({ response }) {
        const { status, statusText } = response;
        if (status >= 200 && status < 300) return pass(`Page responded with ${status} ${statusText}`.trim());
        return fail(
          `Page responded with ${status} ${statusText}`.trim(),
          'Search engines only index pages that return a 2xx status. Fix the error or the redirect.',
        );
      },
    },
    {
      id: 'title',
      title: 'Title tag',
      weight: 3,
      requiresHtml: true,
      run({ $ }) {
        const title = collapseWhitespace($('head title').first().text() || $('title').first().text());
        if (!title) return fail('Missing <title> tag.', 'Add a unique, descriptive <title> of 30-60 characters.');
        if (title.length < 10) {
          return warn(`Title is very short (${title.length} chars): "${title}"`, 'Use a descriptive title of 30-60 characters.');
        }
        if (title.length > 60) {
          return warn(
            `Title is ${title.length} chars and may be truncated in search results: "${truncate(title, 70)}"`,
            'Keep titles at or under about 60 characters.',
          );
        }
        return pass(`"${title}" (${title.length} chars)`);
      },
    },
    {
      id: 'meta-description',
      title: 'Meta description',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const desc = collapseWhitespace($('meta[name="description" i]').attr('content'));
        if (!desc) {
          return fail('Missing meta description.', 'Add <meta name="description" content="..."> summarising the page in 50-160 characters.');
        }
        if (desc.length < 50 || desc.length > 160) {
          return warn(
            `Description is ${desc.length} chars (ideal: 50-160).`,
            'Aim for 50-160 characters so it is not truncated or too thin.',
          );
        }
        return pass(`${desc.length} chars: "${truncate(desc, 70)}"`);
      },
    },
    {
      id: 'h1',
      title: 'Main heading (h1)',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const h1s = $('h1');
        if (h1s.length === 0) return fail('No <h1> found.', 'Add exactly one <h1> describing the page topic.');
        if (h1s.length > 1) {
          return warn(`${h1s.length} <h1> elements found.`, 'Use a single <h1> per page and <h2>-<h6> for sub-sections.');
        }
        return pass(`"${truncate(collapseWhitespace(h1s.first().text()), 70)}"`);
      },
    },
    {
      id: 'heading-order',
      title: 'Heading hierarchy',
      requiresHtml: true,
      run({ $ }) {
        const levels = $('h1,h2,h3,h4,h5,h6')
          .map((_, el) => Number(el.name[1]))
          .get();
        if (levels.length === 0) return info('No headings on the page.');
        const skips = [];
        for (let i = 1; i < levels.length; i++) {
          if (levels[i] - levels[i - 1] > 1) skips.push(`h${levels[i - 1]} -> h${levels[i]}`);
        }
        if (skips.length) {
          return warn('Heading levels are skipped.', 'Do not skip levels (e.g. h2 straight to h4); it confuses outlines and assistive tech.', {
            details: limitList(skips),
          });
        }
        return pass(`${levels.length} headings in a logical order`);
      },
    },
    {
      id: 'canonical',
      title: 'Canonical URL',
      requiresHtml: true,
      run({ $, finalUrl }) {
        const href = $('link[rel="canonical" i]').attr('href');
        if (!href) return warn('No canonical link found.', 'Add <link rel="canonical" href="..."> to avoid duplicate-content issues.');
        const resolved = resolveUrl(href, finalUrl);
        if (!resolved) return fail(`Canonical URL is invalid: "${href}"`, 'Use a valid absolute URL.');
        return pass(resolved.href);
      },
    },
    {
      id: 'indexable',
      title: 'Indexability',
      weight: 2,
      requiresHtml: true,
      run({ $, response }) {
        const meta = ($('meta[name="robots" i]').attr('content') || '').toLowerCase();
        const header = (response.headers['x-robots-tag'] || '').toLowerCase();
        const blocked = [meta, header].some((v) => v.includes('noindex'));
        if (blocked) {
          return warn(
            'Page is marked noindex and will not appear in search results.',
            'Remove "noindex" from the robots meta tag / X-Robots-Tag header if the page should be indexed.',
          );
        }
        return pass('Page can be indexed');
      },
    },
    {
      id: 'open-graph',
      title: 'Open Graph tags',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const missing = ['og:title', 'og:description', 'og:image'].filter((p) => !$(`meta[property="${p}"]`).attr('content'));
        if (missing.length) {
          return warn(`Missing ${missing.join(', ')}.`, 'Add Open Graph tags so links look good when shared on social platforms.');
        }
        return pass('og:title, og:description and og:image present');
      },
    },
    {
      id: 'twitter-card',
      title: 'Twitter / X card',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const card = $('meta[name="twitter:card"]').attr('content');
        if (!card) return warn('No twitter:card meta tag.', 'Add <meta name="twitter:card" content="summary_large_image">.');
        return pass(`twitter:card = ${card}`);
      },
    },
    {
      id: 'viewport',
      title: 'Mobile viewport',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const content = $('meta[name="viewport" i]').attr('content');
        if (!content) {
          return fail('No viewport meta tag.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
        }
        if (!/width\s*=\s*device-width/i.test(content)) {
          return warn(`Viewport is "${content}".`, 'Use width=device-width for a mobile-friendly layout.');
        }
        return pass(content);
      },
    },
    {
      id: 'structured-data',
      title: 'Structured data (JSON-LD)',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const blocks = $('script[type="application/ld+json"]');
        if (blocks.length === 0) return info('No JSON-LD structured data found (optional, but enables rich results).');
        let invalid = 0;
        blocks.each((_, el) => {
          try {
            JSON.parse($(el).text());
          } catch {
            invalid++;
          }
        });
        if (invalid) {
          return fail(`${invalid} JSON-LD block(s) contain invalid JSON.`, 'Validate with a JSON linter or Google Rich Results Test.');
        }
        return pass(`${blocks.length} valid JSON-LD block(s)`);
      },
    },
    {
      id: 'link-text',
      title: 'Descriptive link text',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const bad = [];
        $('a[href]').each((_, el) => {
          const text = collapseWhitespace($(el).text()).toLowerCase();
          if (GENERIC_LINK_TEXT.has(text)) bad.push(`"${text}" -> ${$(el).attr('href')}`);
        });
        if (bad.length) {
          return warn(`${bad.length} link(s) use generic text like "click here".`, 'Use link text that describes the destination.', {
            details: limitList(bad),
          });
        }
        return pass('No generic link text found');
      },
    },
    {
      id: 'content-length',
      title: 'Content amount',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const clone = $('body').clone();
        clone.find('script,style,noscript,template').remove();
        const words = collapseWhitespace(clone.text()).split(' ').filter(Boolean).length;
        if (words < 100) {
          return warn(`Only ${words} words of visible text.`, 'Thin pages rank poorly; add useful content (300+ words is a common guideline).');
        }
        return pass(`${words} words of visible text`);
      },
    },
    {
      id: 'favicon',
      title: 'Favicon',
      weight: 0.5,
      requiresHtml: true,
      async run(ctx) {
        if (ctx.$('link[rel~="icon" i]').length) return pass('Declared via <link rel="icon">');
        const res = await ctx.fetchResource(`${ctx.origin}/favicon.ico`);
        if (res && res.status === 200 && /image|icon/i.test(res.headers['content-type'] || '')) {
          return pass('/favicon.ico is available');
        }
        return warn('No favicon found.', 'Add <link rel="icon" href="/favicon.ico"> (or an SVG/PNG icon).');
      },
    },
    {
      id: 'robots-txt',
      title: 'robots.txt',
      weight: 1,
      async run(ctx) {
        const res = await ctx.fetchResource(`${ctx.origin}/robots.txt`);
        if (!res || res.status >= 400) {
          return warn('No robots.txt found.', 'Add /robots.txt to guide crawlers and point them to your sitemap.');
        }
        if (/html/i.test(res.headers['content-type'] || '')) {
          return warn('/robots.txt returns an HTML page (soft 404).', 'Serve a real plain-text robots.txt.');
        }
        const { groups } = parseRobots(res.body);
        const blocksAll = groups.some(
          (g) => g.agents.includes('*') && g.rules.some((r) => r.type === 'disallow' && r.path === '/'),
        );
        if (blocksAll) {
          return warn('robots.txt disallows the whole site for all crawlers.', 'Remove "Disallow: /" if you want to be indexed.');
        }
        return pass('robots.txt found');
      },
    },
    {
      id: 'sitemap',
      title: 'XML sitemap',
      weight: 1,
      async run(ctx) {
        const robots = await ctx.fetchResource(`${ctx.origin}/robots.txt`);
        const declared = robots && robots.status < 400 ? parseRobots(robots.body).sitemaps : [];
        const candidates = declared.length ? declared : [`${ctx.origin}/sitemap.xml`];
        for (const candidate of candidates) {
          const res = await ctx.fetchResource(candidate);
          if (res && res.status === 200 && /<(urlset|sitemapindex)/i.test(res.body)) {
            return pass(`Found ${candidate}`);
          }
        }
        return warn('No valid XML sitemap found.', 'Publish /sitemap.xml and reference it from robots.txt with a "Sitemap:" line.');
      },
    },
  ],
};
