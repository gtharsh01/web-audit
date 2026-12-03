import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { AuditError } from './errors.js';
import { renderConsole } from './reporters/console.js';
import { renderHtml } from './reporters/html.js';
import { renderJson } from './reporters/json.js';
import { audit, DEFAULT_OPTIONS } from './runner.js';
import { categories } from './checks/index.js';
import { NAME, VERSION } from './version.js';

const FORMATS = ['console', 'json', 'html'];

const OPTIONS = {
  format: { type: 'string', short: 'f', default: 'console' },
  output: { type: 'string', short: 'o' },
  only: { type: 'string', short: 'c', multiple: true },
  skip: { type: 'string', short: 's', multiple: true },
  threshold: { type: 'string', short: 't' },
  timeout: { type: 'string' },
  'check-links': { type: 'boolean' },
  'max-links': { type: 'string' },
  'user-agent': { type: 'string' },
  header: { type: 'string', short: 'H', multiple: true },
  quiet: { type: 'boolean', short: 'q' },
  'no-color': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

export function helpText() {
  return `${NAME} v${VERSION} - audit websites for SEO, security, accessibility and performance

Usage
  ${NAME} <url...> [options]

Examples
  ${NAME} example.com
  ${NAME} https://example.com --format html --output report.html
  ${NAME} example.com --only seo,security --threshold 80
  ${NAME} example.com --check-links --format json

Options
  -f, --format <type>      Output format: ${FORMATS.join(' | ')} (default: console)
  -o, --output <file>      Write the report to a file instead of stdout
  -c, --only <categories>  Only run these categories (comma-separated): ${categories.map((c) => c.id).join(', ')}
  -s, --skip <checks>      Skip checks by id (comma-separated), e.g. robots-txt,favicon
  -t, --threshold <0-100>  Exit with code 1 if any site scores below this (for CI)
      --check-links        Also check the page's links for 4xx/5xx errors
      --max-links <n>      Maximum links to check (default: ${DEFAULT_OPTIONS.maxLinks})
      --timeout <ms>       Request timeout (default: ${DEFAULT_OPTIONS.timeout})
      --user-agent <ua>    Custom User-Agent header
  -H, --header <h>         Extra request header, e.g. -H "Authorization: Bearer x" (repeatable)
  -q, --quiet              Hide passing checks in console output
      --no-color           Disable colored output
  -v, --version            Print version
  -h, --help               Show this help

Exit codes
  0  success    1  score below --threshold    2  could not audit a URL or bad usage
`;
}

const splitList = (values = []) => values.flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);

function parseNumber(name, value, { min = 0, max = Infinity } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new AuditError(`--${name} must be a number between ${min} and ${max}.`);
  }
  return n;
}

function parseHeaders(list = []) {
  const headers = {};
  for (const h of list) {
    const idx = h.indexOf(':');
    if (idx < 1) throw new AuditError(`Invalid header "${h}". Use "Name: value".`);
    headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
  }
  return headers;
}

/**
 * Run the CLI. Returns the process exit code instead of exiting,
 * which keeps it easy to test.
 */
export async function run(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const env = io.env ?? process.env;

  let args;
  try {
    args = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (err) {
    stderr.write(`${err.message}\n\nRun "${NAME} --help" for usage.\n`);
    return 2;
  }
  const { values, positionals } = args;

  if (values.help) {
    stdout.write(helpText());
    return 0;
  }
  if (values.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (!positionals.length) {
    stderr.write(`Please provide at least one URL.\n\n${helpText()}`);
    return 2;
  }

  let config;
  try {
    if (!FORMATS.includes(values.format)) {
      throw new AuditError(`Unknown format "${values.format}". Use one of: ${FORMATS.join(', ')}.`);
    }
    config = {
      format: values.format,
      threshold: values.threshold === undefined ? null : parseNumber('threshold', values.threshold, { max: 100 }),
      options: {
        only: splitList(values.only),
        skip: splitList(values.skip),
        checkLinks: Boolean(values['check-links']),
        headers: parseHeaders(values.header),
        ...(values.timeout && { timeout: parseNumber('timeout', values.timeout, { min: 1 }) }),
        ...(values['max-links'] && { maxLinks: parseNumber('max-links', values['max-links'], { min: 1 }) }),
        ...(values['user-agent'] && { userAgent: values['user-agent'] }),
      },
    };
  } catch (err) {
    stderr.write(`${err.message}\n`);
    return 2;
  }

  const reports = [];
  let exitCode = 0;
  for (const target of positionals) {
    if (stderr.isTTY) stderr.write(`Auditing ${target} ...\n`);
    try {
      reports.push(await audit(target, config.options));
    } catch (err) {
      if (!(err instanceof AuditError)) throw err;
      stderr.write(`Error: ${err.message}\n`);
      exitCode = 2;
    }
  }
  if (!reports.length) return exitCode;

  const toFile = Boolean(values.output) || config.format === 'html';
  const useColor = !toFile && Boolean(stdout.isTTY) && !values['no-color'] && !('NO_COLOR' in env);

  let text;
  if (config.format === 'json') text = renderJson(reports);
  else if (config.format === 'html') text = renderHtml(reports);
  else text = reports.map((r) => renderConsole(r, { color: useColor, quiet: values.quiet })).join('\n');

  if (toFile) {
    const file = resolve(values.output ?? 'web-audit-report.html');
    writeFileSync(file, text);
    stderr.write(`Report written to ${file}\n`);
  } else {
    stdout.write(text);
  }

  if (config.threshold !== null) {
    const below = reports.filter((r) => r.score !== null && r.score < config.threshold);
    if (below.length) {
      for (const r of below) stderr.write(`Score ${r.score} for ${r.finalUrl} is below threshold ${config.threshold}.\n`);
      exitCode = Math.max(exitCode, 1);
    }
  }
  return exitCode;
}
