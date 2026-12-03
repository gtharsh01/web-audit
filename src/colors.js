const CODES = {
  bold: 1,
  dim: 2,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
};

/** Tiny ANSI helper. With `enabled = false` every function is the identity. */
export function createColors(enabled) {
  const colors = {};
  for (const [name, code] of Object.entries(CODES)) {
    colors[name] = enabled ? (s) => `\u001b[${code}m${s}\u001b[0m` : (s) => String(s);
  }
  return colors;
}
