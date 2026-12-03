# web-audit

Audit any website from your terminal. One command checks **SEO**, **security**, **accessibility** and **performance**, gives you a 0-100 score per category, and tells you exactly how to fix what it finds.

- Zero config - just give it a URL
- Single small dependency ([cheerio](https://cheerio.js.org)), no headless browser to download
- Console, JSON and standalone HTML reports
- CI friendly: fail the build when the score drops below a threshold
- Usable as a CLI or as a Node.js library

## Install

```bash
# run without installing
npx web-audit example.com

# or install globally
npm install -g web-audit

# or add to a project
npm install --save-dev web-audit
```

Requires Node.js 18.17 or newer.

## Usage

```bash
web-audit example.com                          # audit one site
web-audit https://a.com https://b.com          # audit several
web-audit example.com -f html -o report.html   # shareable HTML report
web-audit example.com -f json > report.json    # machine readable
web-audit example.com -c seo,security          # only some categories
web-audit example.com --check-links            # also look for broken links
web-audit example.com -t 80                    # exit 1 if score < 80 (CI)
```

### Options

| Option | Description |
| --- | --- |
| `-f, --format <type>` | `console` (default), `json` or `html` |
| `-o, --output <file>` | Write the report to a file (`html` defaults to `web-audit-report.html`) |
| `-c, --only <list>` | Comma-separated categories: `seo`, `security`, `accessibility`, `performance`, `links` |
| `-s, --skip <list>` | Comma-separated check ids to skip, e.g. `robots-txt,favicon` |
| `-t, --threshold <0-100>` | Exit with code `1` if any site scores below this |
| `--check-links` | Check the page's links for 4xx/5xx responses |
| `--max-links <n>` | Max links to check (default `50`) |
| `--timeout <ms>` | Request timeout (default `15000`) |
| `--user-agent <ua>` | Custom `User-Agent` |
| `-H, --header <h>` | Extra request header, repeatable: `-H "Authorization: Bearer x"` |
| `-q, --quiet` | Hide passing checks in console output |
| `--no-color` | Disable colors (also honours `NO_COLOR`) |

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Audit completed (and score met `--threshold`, if set) |
| `1` | A score was below `--threshold` |
| `2` | A URL could not be audited, or the command was used incorrectly |

### GitHub Actions example

```yaml
- run: npx web-audit https://your-site.com --threshold 80 --format html --output audit.html
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: web-audit, path: audit.html }
```

## What it checks

| Category | Checks |
| --- | --- |
| **SEO** | HTTP status, title, meta description, h1, heading order, canonical, indexability (noindex), Open Graph, Twitter card, viewport, JSON-LD, link text, content amount, favicon, robots.txt, sitemap.xml |
| **Security** | HTTPS, HTTP→HTTPS redirect, TLS certificate and expiry, TLS version, HSTS, CSP, X-Content-Type-Options, clickjacking protection, Referrer-Policy, Permissions-Policy, server info disclosure, cookie flags, mixed content, SRI, security.txt |
| **Accessibility** | `lang`, image alt, form labels, link and button names, zoom not disabled, `<main>` landmark, skip link, duplicate ids, positive tabindex, iframe titles, autoplay |
| **Performance** | TTFB, download time, HTML size, compression, caching headers, redirect chain, render-blocking scripts, image dimensions, lazy loading, modern image formats, resource count, third-party domains, DOM size |
| **Links** *(opt-in)* | Broken links (4xx/5xx/unreachable) |

Each check returns `pass`, `warn`, `fail` or `info`. `info` results are notes and are not scored. Checks carry a weight, so a missing HTTPS setup costs far more than a missing Twitter card.

> web-audit analyses the **server-rendered HTML and HTTP response** of a single page. It does not execute JavaScript, so client-rendered content (SPAs) is not visible to it, and it is not a replacement for Lighthouse's lab metrics such as LCP or CLS.

## Programmatic API

```js
import { audit, renderHtml } from 'web-audit';
import { writeFileSync } from 'node:fs';

const report = await audit('https://example.com', {
  only: ['seo', 'security'],   // optional
  skip: ['favicon'],           // optional
  checkLinks: false,
  timeout: 10000,
});

console.log(report.score, report.grade);          // 82 'B'
for (const cat of report.categories) {
  console.log(cat.title, cat.score);
  for (const check of cat.checks) {
    if (check.status === 'fail') console.log(' -', check.title, check.recommendation);
  }
}

writeFileSync('report.html', renderHtml([report]));
```

`audit()` throws an `AuditError` when the site cannot be reached or the input is invalid.

### Report shape

```jsonc
{
  "tool": { "name": "web-audit", "version": "0.1.0" },
  "url": "https://example.com/",
  "finalUrl": "https://example.com/",
  "score": 80, "grade": "B",
  "summary": { "pass": 33, "warn": 10, "fail": 7, "info": 5 },
  "response": { "status": 200, "ttfbMs": 92, "totalMs": 95, "bytes": 577, "redirects": 0 },
  "categories": [
    {
      "id": "seo", "title": "SEO", "score": 68, "grade": "D",
      "counts": { "pass": 6, "warn": 6, "fail": 2, "info": 2 },
      "checks": [
        { "id": "title", "status": "pass", "weight": 3, "message": "...", "recommendation": "...", "details": ["..."] }
      ]
    }
  ]
}
```

## Contributing

Checks are small and self-contained - adding one is the easiest way to contribute.

```bash
git clone https://github.com/gtharsh01/web-audit.git
cd web-audit
npm install
npm test
node bin/web-audit.js example.com
```

A check lives in `src/checks/<category>.js`:

```js
{
  id: 'my-check',
  title: 'My check',
  weight: 1,            // relative importance
  requiresHtml: true,   // skipped automatically for non-HTML responses
  run({ $, response, finalUrl, fetchResource }) {
    return $('h1').length ? pass('Has an h1') : fail('No h1', 'Add one.');
  },
}
```

Please add a test in `test/` for every new check (the fixture server in `test/helpers/server.js` serves a good and a deliberately bad page).

## License

MIT
