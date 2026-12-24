/**
 * Strict positive integer parser for query/path IDs.
 * Rejects NaN, floats, negatives, empty strings, and injection payloads (e.g. "43 OR 1=1").
 */
function parsePositiveInt(raw) {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim();
  if (!/^[1-9]\d*$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) ? num : null;
}

/**
 * Strict non-negative integer parser (e.g. for pagination offsets).
 * Accepts '0' or positive integers without leading zeros; rejects negatives, floats, NaN, and SQLi.
 */
function parseNonNegativeInt(raw) {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim();
  if (!/^(0|[1-9]\d*)$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) ? num : null;
}

module.exports = { parsePositiveInt, parseNonNegativeInt };
