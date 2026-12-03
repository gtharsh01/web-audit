import { collapseWhitespace, limitList, truncate } from '../util.js';
import { fail, info, pass, warn } from './helpers.js';

const NON_LABELLED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

export default {
  id: 'accessibility',
  title: 'Accessibility',
  checks: [
    {
      id: 'html-lang',
      title: 'Document language',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const lang = ($('html').attr('lang') || '').trim();
        if (!lang) return fail('<html> has no lang attribute.', 'Add lang="en" (or the right language) so screen readers pronounce text correctly.');
        return pass(`lang="${lang}"`);
      },
    },
    {
      id: 'image-alt',
      title: 'Image alt text',
      weight: 3,
      requiresHtml: true,
      run({ $ }) {
        const missing = [];
        let total = 0;
        $('img').each((_, el) => {
          total++;
          const $el = $(el);
        if ($el.attr('alt') === undefined && $el.attr('role') !== 'presentation' && $el.attr('aria-hidden') !== 'true') {
            missing.push($el.attr('src') || $el.attr('data-src') || '(no src)');
          }
        });
        if (total === 0) return info('No <img> elements on the page.');
        if (missing.length) {
          return fail(`${missing.length} of ${total} image(s) have no alt attribute.`, 'Add descriptive alt text, or alt="" for purely decorative images.', {
            details: limitList(missing.map((s) => truncate(s, 90))),
          });
        }
        return pass(`All ${total} image(s) have alt attributes`);
      },
    },
    {
      id: 'form-labels',
      title: 'Form field labels',
      weight: 3,
      requiresHtml: true,
      run({ $ }) {
        const unlabelled = [];
        let total = 0;
        $('input, select, textarea').each((_, el) => {
          const $el = $(el);
          const type = ($el.attr('type') || 'text').toLowerCase();
          if (el.name === 'input' && NON_LABELLED_INPUT_TYPES.has(type)) return;
          total++;
          const id = $el.attr('id');
          const labelled =
            $el.attr('aria-label') ||
            $el.attr('aria-labelledby') ||
            $el.attr('title') ||
            $el.closest('label').length ||
            (id && $(`label[for="${id.replace(/"/g, '\\"')}"]`).length);
          if (!labelled) unlabelled.push(`<${el.name}${$el.attr('name') ? ` name="${$el.attr('name')}"` : ''}>`);
        });
        if (total === 0) return info('No form fields on the page.');
        if (unlabelled.length) {
          return fail(`${unlabelled.length} of ${total} form field(s) have no label.`, 'Associate each field with a <label for="id"> or aria-label. Placeholders are not labels.', {
            details: limitList(unlabelled),
          });
        }
        return pass(`All ${total} form field(s) are labelled`);
      },
    },
    {
      id: 'link-names',
      title: 'Links have accessible names',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const empty = [];
        $('a[href]').each((_, el) => {
          const $el = $(el);
          const named =
            collapseWhitespace($el.text()) ||
            $el.attr('aria-label') ||
            $el.attr('aria-labelledby') ||
            $el.attr('title') ||
            $el.find('img[alt]:not([alt=""])').length ||
            $el.find('svg title').length;
          if (!named) empty.push($el.attr('href'));
        });
        if (empty.length) {
          return fail(`${empty.length} link(s) have no accessible name.`, 'Give icon-only links an aria-label or visually hidden text.', {
            details: limitList(empty.map((s) => truncate(s, 90))),
          });
        }
        return pass('All links have accessible names');
      },
    },
    {
      id: 'button-names',
      title: 'Buttons have accessible names',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        let empty = 0;
        $('button, [role="button"], input[type="submit"], input[type="button"]').each((_, el) => {
          const $el = $(el);
          const named =
            collapseWhitespace($el.text()) ||
            $el.attr('value') ||
            $el.attr('aria-label') ||
            $el.attr('aria-labelledby') ||
            $el.attr('title') ||
            $el.find('img[alt]:not([alt=""])').length;
          if (!named) empty++;
        });
        if (empty) return fail(`${empty} button(s) have no accessible name.`, 'Add visible text or an aria-label to every button.');
        return pass('All buttons have accessible names');
      },
    },
    {
      id: 'zoom',
      title: 'Zoom not disabled',
      weight: 2,
      requiresHtml: true,
      run({ $ }) {
        const content = $('meta[name="viewport" i]').attr('content') || '';
        const maxScale = Number(/maximum-scale\s*=\s*([\d.]+)/i.exec(content)?.[1]);
        if (/user-scalable\s*=\s*(no|0)/i.test(content) || (Number.isFinite(maxScale) && maxScale < 2)) {
          return fail('The viewport meta tag prevents users from zooming.', 'Remove user-scalable=no and maximum-scale restrictions.');
        }
        return pass('Pinch-zoom is allowed');
      },
    },
    {
      id: 'landmarks',
      title: 'Main landmark',
      weight: 1,
      requiresHtml: true,
      run({ $ }) {
        if ($('main, [role="main"]').length) return pass('A <main> landmark is present');
        return warn('No <main> landmark found.', 'Wrap the primary content in <main> so assistive tech users can jump to it.');
      },
    },
    {
      id: 'skip-link',
      title: 'Skip navigation link',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const found = $('a[href^="#"]')
          .slice(0, 5)
          .toArray()
          .some((el) => /skip/i.test($(el).text()));
        if (found) return pass('Skip link found');
        return warn('No "skip to content" link near the top of the page.', 'Add a visible-on-focus skip link as the first focusable element.');
      },
    },
    {
      id: 'duplicate-ids',
      title: 'Unique element ids',
      weight: 1,
      requiresHtml: true,
      run({ $ }) {
        const seen = new Map();
        $('[id]').each((_, el) => {
          const id = $(el).attr('id');
          if (id) seen.set(id, (seen.get(id) ?? 0) + 1);
        });
        const dupes = [...seen].filter(([, n]) => n > 1).map(([id, n]) => `#${id} (x${n})`);
        if (dupes.length) {
          return warn(`${dupes.length} id value(s) are used more than once.`, 'ids must be unique; duplicates break label and aria references.', {
            details: limitList(dupes),
          });
        }
        return pass('All ids are unique');
      },
    },
    {
      id: 'tabindex',
      title: 'Positive tabindex',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const n = $('[tabindex]')
          .toArray()
          .filter((el) => Number($(el).attr('tabindex')) > 0).length;
        if (n) return warn(`${n} element(s) use a positive tabindex.`, 'Avoid tabindex > 0; fix the DOM order instead.');
        return pass('No positive tabindex values');
      },
    },
    {
      id: 'iframe-title',
      title: 'Iframe titles',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const frames = $('iframe');
        if (!frames.length) return info('No iframes on the page.');
        const missing = frames.toArray().filter((el) => !$(el).attr('title') && !$(el).attr('aria-label')).length;
        if (missing) return warn(`${missing} of ${frames.length} iframe(s) have no title.`, 'Add a title attribute describing the embedded content.');
        return pass('All iframes have titles');
      },
    },
    {
      id: 'autoplay',
      title: 'Autoplaying media',
      weight: 0.5,
      requiresHtml: true,
      run({ $ }) {
        const n = $('video[autoplay], audio[autoplay]')
          .toArray()
          .filter((el) => $(el).attr('muted') === undefined).length;
        if (n) return warn(`${n} media element(s) autoplay with sound.`, 'Do not autoplay audio; mute autoplaying video and provide controls.');
        return pass('No autoplaying media with sound');
      },
    },
  ],
};
