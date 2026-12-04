export function httpError(status, message, extra) {
  const err = new Error(message);
  err.status = status;
  err.extra = extra;
  return err;
}

export const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const isPhotoUrl = (u) => typeof u === 'string' && (/^\/api\/photos\/[a-f0-9]{32}$/.test(u) || /^https:\/\/\S+$/.test(u));

// Keeps only valid photo addresses, at most `max` of them.
export const photoList = (list, max) => (Array.isArray(list) ? list.filter(isPhotoUrl).slice(0, max) : []);

export function normalisePhone(raw = '') {
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('92')) digits = '0' + digits.slice(2);
  return /^03\d{9}$/.test(digits) ? digits : null;
}
