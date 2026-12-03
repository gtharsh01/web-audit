import { createServer } from 'node:http';

const GOOD_PAGE = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<title>A Well Built Example Page For Testing</title>
<meta name="description" content="This is a sample page used to verify that the audit tool recognises well formed markup, metadata and accessibility basics.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="http://127.0.0.1/">
<link rel="icon" href="/favicon.ico">
<meta property="og:title" content="Example"><meta property="og:description" content="Example"><meta property="og:image" content="/og.png">
<meta name="twitter:card" content="summary">
<script src="/app.js" defer></script>
</head><body>
<a href="#main">Skip to content</a>
<main id="main">
<h1>Example heading</h1>
<h2>Sub heading</h2>
<p>${'Lorem ipsum dolor sit amet. '.repeat(40)}</p>
<img src="/a.webp" alt="A thing" width="10" height="10">
<form><label for="q">Search</label><input id="q" name="q"><button type="submit">Go</button></form>
<a href="/about">About our company</a>
</main></body></html>`;

const BAD_PAGE = `<html><head><title>x</title>
<meta name="viewport" content="width=device-width, user-scalable=no">
<script src="/blocking.js"></script></head><body>
<h1>One</h1><h1>Two</h1><h4>Skipped</h4>
<img src="a.jpg"><img src="b.png">
<input name="email">
<a href="/x"></a>
<a href="/y">click here</a>
<div id="dup"></div><div id="dup"></div>
</body></html>`;

/** Start a local fixture server. Returns { url, close }. */
export async function startServer() {
  const server = createServer((req, res) => {
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, { 'content-type': type, ...headers });
      res.end(body);
    };
    switch (req.url) {
      case '/good':
        return send(200, 'text/html; charset=utf-8', GOOD_PAGE, {
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'cache-control': 'public, max-age=300',
        });
      case '/bad':
        return send(200, 'text/html', BAD_PAGE, { 'x-powered-by': 'Express 4.1', 'set-cookie': 'sid=1' });
      case '/robots.txt':
        return send(200, 'text/plain', 'User-agent: *\nDisallow:\nSitemap: ' + `http://${req.headers.host}/sitemap.xml\n`);
      case '/sitemap.xml':
        return send(200, 'application/xml', '<?xml version="1.0"?><urlset></urlset>');
      case '/favicon.ico':
        return send(200, 'image/x-icon', 'ico');
      case '/redirect':
        return send(301, 'text/plain', '', { location: '/good' });
      case '/json':
        return send(200, 'application/json', '{"ok":true}');
      case '/missing':
        return send(404, 'text/html', '<html><body>nope</body></html>');
      case '/about':
        return send(200, 'text/html', '<html><body>about</body></html>');
      default:
        return send(404, 'text/plain', 'not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
