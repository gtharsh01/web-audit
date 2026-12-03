/** One report -> object, several -> array. Pretty-printed. */
export function renderJson(reports) {
  const payload = reports.length === 1 ? reports[0] : reports;
  return `${JSON.stringify(payload, null, 2)}\n`;
}
