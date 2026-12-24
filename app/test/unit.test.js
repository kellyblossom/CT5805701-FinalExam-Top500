const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  parsePositiveInt,
  parseNonNegativeInt,
  normalizeSearchQuery,
  escapeLike
} = require('../utils/validate');
const { formatListLabel } = require('../utils/format');

describe('Unit Tests — Zero-Dependency Input Validation & Helpers', () => {
  it('UT-01: parsePositiveInt accepts valid positive base-10 integers', () => {
    assert.equal(parsePositiveInt('1'), 1);
    assert.equal(parsePositiveInt('43'), 43);
    assert.equal(parsePositiveInt('180490'), 180490);
    assert.equal(parsePositiveInt(' 500 '), 500);
    assert.equal(parsePositiveInt(42), 42);
  });

  it('UT-02: parsePositiveInt rejects zero, negatives, floats, leading zeros, and arrays', () => {
    assert.equal(parsePositiveInt('0'), null);
    assert.equal(parsePositiveInt('-1'), null);
    assert.equal(parsePositiveInt('1.5'), null);
    assert.equal(parsePositiveInt('01'), null);
    assert.equal(parsePositiveInt('0043'), null);
    assert.equal(parsePositiveInt(['43', '44']), null);
  });

  it('UT-03: parsePositiveInt rejects empty, nullish, non-numeric, SQLi, and unsafe integers', () => {
    assert.equal(parsePositiveInt(''), null);
    assert.equal(parsePositiveInt('   '), null);
    assert.equal(parsePositiveInt(null), null);
    assert.equal(parsePositiveInt(undefined), null);
    assert.equal(parsePositiveInt('abc'), null);
    assert.equal(parsePositiveInt('NaN'), null);
    assert.equal(parsePositiveInt('43 OR 1=1'), null);
    assert.equal(parsePositiveInt('43; DROP TABLE Rankings;--'), null);
    assert.equal(parsePositiveInt('9007199254740993'), null);
  });

  it('UT-04: formatListLabel formats June and November Top 500 lists consistently', () => {
    assert.equal(formatListLabel(43, 2026, 11), 'List #43 (Nov 2026)');
    assert.equal(formatListLabel(60, 2018, 6), 'List #60 (Jun 2018)');
    assert.equal(formatListLabel(59, 2018, '11'), 'List #59 (Nov 2018)');
    assert.equal(formatListLabel(58, 2019, '06'), 'List #58 (Jun 2019)');
  });

  it('UT-05: parseNonNegativeInt accepts zero and positive integers and rejects invalid inputs', () => {
    assert.equal(parseNonNegativeInt('0'), 0);
    assert.equal(parseNonNegativeInt(0), 0);
    assert.equal(parseNonNegativeInt('30'), 30);
    assert.equal(parseNonNegativeInt(' 120 '), 120);
    assert.equal(parseNonNegativeInt('-1'), null);
    assert.equal(parseNonNegativeInt('01'), null);
    assert.equal(parseNonNegativeInt('1.5'), null);
    assert.equal(parseNonNegativeInt('abc'), null);
    assert.equal(parseNonNegativeInt(['0', '30']), null);
    assert.equal(parseNonNegativeInt(null), null);
    assert.equal(parseNonNegativeInt(''), null);
  });

  it('UT-06: normalizeSearchQuery handles parameter-pollution arrays, non-strings, and oversized strings', () => {
    assert.equal(normalizeSearchQuery('  Frontier  '), 'Frontier');
    assert.equal(normalizeSearchQuery(['First', 'Second']), 'First');
    assert.equal(normalizeSearchQuery([123, 'Second']), '');
    assert.equal(normalizeSearchQuery(null), '');
    assert.equal(normalizeSearchQuery(undefined), '');
    assert.equal(normalizeSearchQuery('A'.repeat(500)).length, 120);
  });

  it('UT-07: escapeLike escapes SQL LIKE metacharacters (\\, %, _) for literal matching', () => {
    assert.equal(escapeLike('100%_real\\path'), '100\\%\\_real\\\\path');
    assert.equal(escapeLike('Oak Ridge'), 'Oak Ridge');
    assert.equal(escapeLike('_'), '\\_');
    assert.equal(escapeLike('%'), '\\%');
  });
});
