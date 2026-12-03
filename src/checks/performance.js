import { formatBytes, limitList, resolveUrl } from '../util.js';
import { fail, info, pass, warn } from './helpers.js';

const COMPRESSION = /\b(gzip|br|zstd|deflate)\b/i;

export default {
  id: 'performance',
  title: 'Performance',
  checks: [
    {
      id: 'ttfb',
      title: 'Time to first byte',
      weight: 2,
      run({ response }) {
        const ms = response.timing.ttfb;
        if (ms <= 800) return pass(`${ms} ms`);
        if (ms <= 1800) return warn(`${ms} ms (good is under 800 ms).`, 'Add server-side caching or a CDN, and look for slow backend queries.');
        return fail(`${ms} ms (good is under 800 ms).`, 'Server response is slow: add caching or a CDN and profile the backend.');
      },
    },
    {
      id: 'response-time',
      title: 'Total download time',
      weight: 1,
      run({ response }) {
        const ms = response.timing.total;
        if (ms <= 1500) return pass(`${ms} ms including redirects`);
        if (ms <= 3000) return warn(`${ms} ms including redirects.`, 'Reduce page weight and redirects.');
        return fail(`${ms} ms including redirects.`, 'Page takes too long to download; reduce size and enable compression/CDN.');
      },
    },
    {
      id: 'html-size',
      title: 'HTML size',
      weight: 1,
      run({ response }) {
        const kb = response.bytes / 1024;
        const label = `${formatBytes(response.bytes)}${response.truncated ? '+' : ''} uncompressed`;
        if (kb <= 100) return pass(label);
        if (kb <= 500) return warn(`${label} (large for a single document).`, 'Reduce inline scripts/styles and the amount of server-rendered markup.');
        return fail(`${label} (very large).`, 'Split the page, lazy-load content and remove inline bloat.');
      },
    },
    {
      id: 'compression',
      title: 'Text compression',
      weight: 2,
      run({ response }) {
        const enc = response.headers['content-encoding'];
        if (enc && COMPRESSION.test(enc)) return pass(`Compressed with ${enc}`);
        if (response.bytes < 1400) return info('Response is too small for compression to matter.');
        return fail('Response is not compressed.', 'Enable gzip or Brotli compression on your server/CDN.');
      },
    },
    {
      id: 'caching',
      title: 'Caching headers',
      weight: 1,
      run({ response }) {
        const h = response.headers;
        const cc = h['cache-control'];
        if (cc && /no-store/i.test(cc)) return warn('Cache-Control: no-store prevents all caching.', 'Allow validation caching (ETag/Last-Modified) unless the page is truly private.');
        if (cc || h.etag || h['last-modified'] || h.expires) {
          return pass([cc && `Cache-Control: ${cc}`, h.etag && 'ETag', h['last-modified'] && 'Last-Modified'].filter(Boolean).join(', ') || 'Caching headers present');
        }
        return warn('No caching headers (Cache-Control, ETag, Last-Modified).', 'Send Cache-Control and a validator (ETag) so browsers and CDNs can revalidate cheaply.');
      },
    },
    {
      id: 'redirects',
      title: 'Redirect chain',
      weight: 1,
      run({ response }) {
        const n = response.redirects.length;
        const chain = response.redirects.map((r) => `${r.status} ${r.from} -> ${r.to}`);
        if (n === 0) return pass('No redirects');
        if (n === 1) return pass('1 redirect', { details: chain });
        if (n === 2) return warn('2 redirects before the final page.', 'Link directly to the final URL to save round trips.', { details: chain });
        return fail(`${n} redirects before the final page.`, 'Collapse the redirect chain into a single hop.', { details: chain });
      },
    },
    {
      id: 'render-blocking',
      title: 'Render-blocking scripts',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const blocking = $('head script[src]')
          .toArray()
          .filter((el) => {
            const a = el.attribs;
            return a.async === undefined && a.defer === undefined && (a.type || '').toLowerCase() !== 'module';
          })
          .map((el) => el.attribs.src);
        if (blocking.length) {
          return warn(`${blocking.length} script(s) in <head> block rendering.`, 'Add defer or async (or move them to the end of <body>).', { details: limitList(blocking) });
        }
        return pass('No render-blocking scripts in <head>');
      },
    },
    {
      id: 'image-dimensions',
      title: 'Image dimensions (layout shift)',
      weight: 1,
      requiresHtml: true,
      run({ $ }) {
        const imgs = $('img').toArray();
        if (!imgs.length) return info('No <img> elements on the page.');
        const missing = imgs.filter((el) => !(el.attribs.width && el.attribs.height) && !/aspect-ratio/i.test(el.attribs.style || '')).length;
        if (missing) {
          return warn(`${missing} of ${imgs.length} image(s) lack width/height.`, 'Set width and height attributes (or aspect-ratio) to prevent layout shifts.');
        }
        return pass('All images declare dimensions');
      },
    },
    {
      id: 'lazy-loading',
      title: 'Lazy-loaded images',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const imgs = $('img').toArray();
        if (imgs.length <= 3) return info('Few images - lazy loading is not needed.');
        const eager = imgs.slice(3).filter((el) => (el.attribs.loading || '').toLowerCase() !== 'lazy').length;
        if (eager > 2) return warn(`${eager} below-the-fold image(s) are not lazy-loaded.`, 'Add loading="lazy" to images that are not in the first viewport.');
        return pass('Below-the-fold images are lazy-loaded');
      },
    },
    {
      id: 'modern-images',
      title: 'Modern image formats',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const srcs = $('img[src]')
          .map((_, el) => $(el).attr('src'))
          .get()
          .map((s) => s.split(/[?#]/)[0].toLowerCase());
        if (!srcs.length) return info('No images to evaluate.');
        const legacy = srcs.filter((s) => /\.(jpe?g|png|gif|bmp)$/.test(s)).length;
        const modern = srcs.filter((s) => /\.(webp|avif|svg)$/.test(s)).length;
        const hasPicture = $('picture source[type]').length > 0;
        if (legacy > 0 && modern === 0 && !hasPicture) {
          return warn(`${legacy} image(s) use JPEG/PNG/GIF only.`, 'Serve WebP or AVIF (via <picture> or your CDN) for much smaller files.');
        }
        return pass('Modern image formats in use');
      },
    },
    {
      id: 'request-count',
      title: 'Number of page resources',
      weight: 1,
      requiresHtml: true,
      run({ $ }) {
        const scripts = $('script[src]').length;
        const styles = $('link[rel="stylesheet"]').length;
        const images = $('img[src], source[src], video[poster]').length;
        const total = scripts + styles + images + $('iframe[src]').length;
        const summary = `${total} resources referenced (${scripts} scripts, ${styles} stylesheets, ${images} images)`;
        if (total <= 80) return pass(summary);
        if (total <= 150) return warn(summary, 'Bundle scripts/styles, use sprites or inline small assets.');
        return fail(summary, 'Too many requests: bundle, defer and remove unused resources.');
      },
    },
    {
      id: 'third-parties',
      title: 'Third-party domains',
      weight: 1,
      requiresHtml: true,
      run({ $, finalUrl }) {
        const pageHost = new URL(finalUrl).hostname;
        const hosts = new Set();
        $('script[src], link[rel="stylesheet"][href], img[src], iframe[src]').each((_, el) => {
          const url = resolveUrl($(el).attr('src') || $(el).attr('href'), finalUrl);
          if (url && /^https?:$/.test(url.protocol) && url.hostname !== pageHost && !url.hostname.endsWith(`.${pageHost}`)) {
            hosts.add(url.hostname);
          }
        });
        if (hosts.size <= 8) return pass(`${hosts.size} third-party domain(s)`);
        return warn(`${hosts.size} third-party domains are loaded.`, 'Each extra origin costs a DNS/TLS handshake; remove unneeded trackers and widgets.', {
          details: limitList([...hosts]),
        });
      },
    },
    {
      id: 'dom-size',
      title: 'DOM size',
      weight: 1,
      requiresHtml: true,
      run({ $ }) {
        const n = $('*').length;
        if (n <= 1500) return pass(`${n} elements`);
        if (n <= 3000) return warn(`${n} elements (large).`, 'Large DOMs slow style calculation and layout; simplify the markup or virtualise long lists.');
        return fail(`${n} elements (excessive).`, 'Reduce DOM size: paginate, virtualise lists and remove wrapper elements.');
      },
    },
  ],
};
