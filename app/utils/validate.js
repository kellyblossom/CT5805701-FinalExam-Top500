/**
 * Strict positive integer parser for query/path IDs.
 * Rejects NaN, floats, negatives, empty strings, arrays, and injection payloads (e.g. "43 OR 1=1").
 */
function parsePositiveInt(raw) {
  if (raw === undefined || raw === null || Array.isArray(raw)) return null;
  const str = String(raw).trim();
  if (!/^[1-9]\d*$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) ? num : null;
}

/**
 * Strict non-negative integer parser (e.g. for pagination offsets).
 * Accepts '0' or positive integers without leading zeros; rejects negatives, floats, NaN, arrays, and SQLi.
 */
function parseNonNegativeInt(raw) {
  if (raw === undefined || raw === null || Array.isArray(raw)) return null;
  const str = String(raw).trim();
  if (!/^(0|[1-9]\d*)$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) ? num : null;
}

/**
 * Safe search keyword normalizer (defends against HTTP Parameter Pollution arrays and oversized inputs).
 */
function normalizeSearchQuery(raw, maxLen = 120) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Escape SQL LIKE wildcard metacharacters (\, %, _) for literal matching with ESCAPE '\\'.
 */
function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

module.exports = { parsePositiveInt, parseNonNegativeInt, normalizeSearchQuery, escapeLike };
