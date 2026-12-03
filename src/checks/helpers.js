// Small builders so each check reads as one line per outcome.

export const pass = (message, extra = {}) => ({ status: 'pass', message, ...extra });
export const info = (message, extra = {}) => ({ status: 'info', message, ...extra });
export const warn = (message, recommendation, extra = {}) => ({
  status: 'warn',
  message,
  recommendation,
  ...extra,
});
export const fail = (message, recommendation, extra = {}) => ({
  status: 'fail',
  message,
  recommendation,
  ...extra,
});
