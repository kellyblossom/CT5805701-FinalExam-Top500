const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const HX = { 'HX-Request': 'true' };

async function get(url, headers = {}) {
  const res = await fetch(BASE + url, { headers });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

describe('TOP500 Analytics — Live Smoke & Security Test Suite', () => {
  it('GET /health returns 200 and confirms DB connectivity', async () => {
    const r = await get('/health');
    assert.equal(r.status, 200);
    const json = JSON.parse(r.text);
    assert.equal(json.status, 'ok');
    assert.equal(json.db, 'connected');
  });

  it('Security headers are present and X-Powered-By is hidden', async () => {
    const r = await get('/overview', HX);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });

  it('Serves all frontend vendor libraries and hero SVG locally (offline-ready)', async () => {
    const htmx = await get('/vendor/htmx.min.js');
    assert.equal(htmx.status, 200);
    const bs = await get('/vendor/bootstrap.min.css');
    assert.equal(bs.status, 200);
    const icons = await get('/vendor/bootstrap-icons/bootstrap-icons.min.css');
    assert.equal(icons.status, 200);
    const svg = await get('/images/supercomputer-hero.svg');
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get('content-type') || '', /image\/svg\+xml/);
  });

  it('Full shell load & HTMX 4.0.1 history restore return full HTML shell', async () => {
    const root = await get('/');
    assert.equal(root.status, 200);
    assert.match(root.text, /<!DOCTYPE html>/);
    assert.match(root.text, /hx-boost:inherited="true"/);

    const restore = await get('/ranks', { 'HX-Request': 'true', 'HX-History-Restore-Request': 'true' });
    assert.equal(restore.status, 200);
    assert.match(restore.text, /<!DOCTYPE html>/);
    assert.match(restore.text, /hx-get="\/ranks"/);
  });

  it('All 6 features (Req 1–5 + Creative Feature 6) render 200 OK', async () => {
    const routes = [
      ['/overview', '9,000'],
      ['/regions', 'Ordered Sum of Rpeak'],
      ['/regions/table?listId=43&sort=rpeak_desc', 'List #43 (Nov 2026)'],
      ['/continents', 'Supercomputer Count by Continent'],
      ['/continents/table?listId=43', 'North America'],
      ['/sites', 'Supercomputer Sites by Country'],
      ['/segments', 'Ordered Segments &amp; Total Cores'],
      ['/ranks', 'Quick presets:'],
      ['/ranks/table?listId=43&minRank=1&maxRank=10', '180490'],
      ['/systems', 'Side-by-Side'],
      ['/systems/search?q=180490', '180490'],
      ['/systems/180490', 'Multi-List Historical Progression'],
      ['/systems/compare?sysA=180490&sysB=180307', 'Efficiency (Rmax / Rpeak)']
    ];
    for (const [url, expected] of routes) {
      const r = await get(url, HX);
      assert.equal(r.status, 200, `${url} should return 200`);
      assert.ok(r.text.includes(expected), `${url} should contain "${expected}"`);
    }
  });

  it('Defensive validation rejects malformed NaN / SQLi inputs with HTTP 400 (never 500)', async () => {
    const badUrls = [
      '/regions/table?listId=abc',
      '/regions/table?regionId=abc',
      '/continents?listId=abc',
      '/continents/table?listId=abc',
      '/sites?countryId=abc',
      '/sites/table?countryId=abc',
      '/segments?countryId=abc&listId=abc',
      '/segments/table?countryId=abc&listId=43',
      '/ranks?listId=abc',
      '/ranks/table?listId=43%20OR%201=1&minRank=1&maxRank=5',
      '/systems/abc',
      '/systems/compare?sysA=abc&sysB=180490'
    ];
    for (const url of badUrls) {
      const r = await get(url, HX);
      assert.equal(r.status, 400, `${url} should return 400, got ${r.status}`);
      assert.ok(!r.text.includes('Server Error'), `${url} leaked 500 error`);
    }
  });

  it('Logical invalid rank range returns clean warning alert', async () => {
    const r = await get('/ranks/table?listId=43&minRank=20&maxRank=5', HX);
    assert.equal(r.status, 200);
    assert.match(r.text, /Please specify a valid range/);
  });

  it('XSS payloads are HTML-escaped and unknown HTMX routes render friendly 404', async () => {
    const xss1 = await get('/sites/table?countryId=47&q=%3Cscript%3Ealert(1)%3C%2Fscript%3E', HX);
    assert.ok(!xss1.text.includes('<script>alert(1)</script>'));
    const xss2 = await get('/systems?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E', HX);
    assert.ok(!xss2.text.includes('<script>alert(1)</script>'));

    const nf = await get('/nonexistent-route', HX);
    assert.equal(nf.status, 404);
    assert.match(nf.text, /Page Not Found/);
    assert.match(nf.text, /Back to Overview/);
  });
});
