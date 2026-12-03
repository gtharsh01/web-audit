const STATUS_VALUE = { pass: 1, warn: 0.5, fail: 0 };

/** Weighted 0-100 score for a list of check results. `info` results are not scored. */
export function scoreResults(results) {
  let earned = 0;
  let total = 0;
  for (const r of results) {
    if (!(r.status in STATUS_VALUE)) continue;
    const weight = r.weight ?? 1;
    earned += STATUS_VALUE[r.status] * weight;
    total += weight;
  }
  return total === 0 ? null : Math.round((earned / total) * 100);
}

export function gradeFor(score) {
  if (score === null || score === undefined) return '-';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

export function countStatuses(results) {
  const counts = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return counts;
}
