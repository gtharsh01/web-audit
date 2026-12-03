import { createColors } from '../colors.js';
import { formatBytes } from '../util.js';

const ICONS = { pass: '✓', warn: '⚠', fail: '✗', info: 'ℹ' };

function scoreColor(c, score) {
  if (score === null) return c.gray;
  if (score >= 90) return c.green;
  if (score >= 70) return c.yellow;
  return c.red;
}

function bar(c, score) {
  const width = 20;
  if (score === null) return c.gray('░'.repeat(width));
  const filled = Math.round((score / 100) * width);
  return scoreColor(c, score)('█'.repeat(filled)) + c.gray('░'.repeat(width - filled));
}

/** Render one report as terminal text. */
export function renderConsole(report, { color = false, quiet = false } = {}) {
  const c = createColors(color);
  const tone = { pass: c.green, warn: c.yellow, fail: c.red, info: c.cyan };
  const out = [];
  const r = report.response;

  out.push('');
  out.push(c.bold(report.finalUrl));
  out.push(
    c.gray(
      `HTTP ${r.status} · TTFB ${r.ttfbMs} ms · ${formatBytes(r.bytes)} · ${r.redirects} redirect(s) · audited in ${(report.durationMs / 1000).toFixed(1)}s`,
    ),
  );
  out.push('');
  out.push(`${c.bold('Overall score')}  ${scoreColor(c, report.score)(c.bold(`${report.score ?? '-'}/100  ${report.grade}`))}`);
  out.push('');

  for (const cat of report.categories) {
    const scoreText = cat.score === null ? 'n/a' : String(cat.score).padStart(3);
    out.push(`${c.bold(cat.title.padEnd(14))} ${bar(c, cat.score)} ${scoreColor(c, cat.score)(scoreText)}`);
  }
  out.push('');

  for (const cat of report.categories) {
    const checks = quiet ? cat.checks.filter((k) => k.status !== 'pass') : cat.checks;
    if (!checks.length) continue;
    out.push(c.bold(`${cat.title}`) + c.gray(`  ${cat.counts.pass} passed · ${cat.counts.warn} warnings · ${cat.counts.fail} failed`));
    for (const check of checks) {
      out.push(`  ${tone[check.status](ICONS[check.status])} ${check.title}${c.gray(` - ${check.message}`)}`);
      if (check.status !== 'pass' && check.recommendation) out.push(`      ${c.dim('→ ' + check.recommendation)}`);
      for (const line of check.details ?? []) out.push(`      ${c.gray('· ' + line)}`);
    }
    out.push('');
  }

  const s = report.summary;
  out.push(
    `${c.green(`${s.pass} passed`)} · ${c.yellow(`${s.warn} warnings`)} · ${c.red(`${s.fail} failed`)} · ${c.cyan(`${s.info} notes`)}`,
  );
  out.push('');
  return out.join('\n');
}
