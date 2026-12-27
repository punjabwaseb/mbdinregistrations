const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;
const CITY_RE = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'’()/-]*$/u;

const cleanText = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

const validateName = (v) => v.length >= 3 && v.length <= 80 && NAME_RE.test(v);
const validateCity = (v) => v.length >= 2 && v.length <= 80 && CITY_RE.test(v);

// Accepts 03XXXXXXXXX, 3XXXXXXXXX, +92..., 0092..., or any 10-15 digit international number.
// Returns the canonical form (+ followed by digits), or null if invalid.
function normalizeMobile(v) {
  let s = String(v ?? '').replace(/[\s\-()]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^03\d{9}$/.test(s)) s = '+92' + s.slice(1);
  else if (/^3\d{9}$/.test(s)) s = '+92' + s;
  else if (/^\d{10,15}$/.test(s)) s = '+' + s;
  return /^\+\d{10,15}$/.test(s) ? s : null;
}

module.exports = { cleanText, validateName, validateCity, normalizeMobile };
