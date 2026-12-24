const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const HX = { 'HX-Request': 'true' };

async function get(url, headers = {}, method = 'GET') {
  const res = await fetch(BASE + url, { method, headers });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

function parseNumber(str) {
  return Number(String(str).replace(/,/g, '').trim());
}

function findOptionValueByLabel(html, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<option value="(\\d+)"[^>]*>${escaped}</option>`);
  const m = html.match(re);
  assert.ok(m, `Could not find <option> for "${label}"`);
  return m[1];
}

function countTableRows(html) {
  const tbody = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!tbody) return 0;
  return (tbody[1].match(/<tr[\s>]/gi) || []).length;
}

describe('E2E Tests — Infrastructure, HTMX 4.0.1, Requirements 1–6, Boundaries & Security', () => {
  // ---------------- Infrastructure & Offline Assets ----------------
  it('TC-01: GET /health returns 200 and confirms live MySQL connectivity', async () => {
    const r = await get('/health');
    assert.equal(r.status, 200);
    const json = JSON.parse(r.text);
    assert.equal(json.status, 'ok');
    assert.equal(json.db, 'connected');
  });

  it('TC-02: Defensive HTTP security headers are present and X-Powered-By is hidden', async () => {
    const r = await get('/overview', HX);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const csp = r.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    const vary = r.headers.get('vary') || '';
    assert.match(vary, /HX-Request/i);
  });

  it('TC-03: All frontend vendor assets, client JS, CSS, and hero SVG serve locally (offline-ready)', async () => {
    const assets = [
      ['/vendor/htmx.min.js', /javascript/],
      ['/client.js', /javascript/],
      ['/vendor/bootstrap.min.css', /text\/css/],
      ['/vendor/bootstrap-icons/bootstrap-icons.min.css', /text\/css/],
      ['/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2', /woff2|octet-stream/],
      ['/style.css', /text\/css/],
      ['/images/supercomputer-hero.svg', /image\/svg\+xml/]
    ];
    for (const [url, ctRe] of assets) {
      const r = await get(url);
      assert.equal(r.status, 200, `${url} should return 200`);
      assert.match(r.headers.get('content-type') || '', ctRe, `${url} content-type mismatch`);
    }
  });

  // ---------------- HTMX 4.0.1 Shell, History Restore & 404 ----------------
  it('TC-04: Root URL returns full HTML shell with HTMX 4.0.1 :inherited attributes', async () => {
    const r = await get('/');
    assert.equal(r.status, 200);
    assert.match(r.text, /<!DOCTYPE html>/);
    assert.match(r.text, /hx-boost:inherited="true"/);
    assert.match(r.text, /hx-target:inherited="#main"/);
    assert.match(r.text, /hx-get="\/overview"/);
  });

  it('TC-05: Direct deep link & HX-History-Restore-Request return full HTML shell with escaped hx-get', async () => {
    const direct = await get('/ranks?listId=43&minRank=1&maxRank=5');
    assert.equal(direct.status, 200);
    assert.match(direct.text, /<!DOCTYPE html>/);
    assert.match(direct.text, /hx-get="\/ranks\?listId/);

    const restore = await get('/ranks', { 'HX-Request': 'true', 'HX-History-Restore-Request': 'true' });
    assert.equal(restore.status, 200);
    assert.match(restore.text, /<!DOCTYPE html>/);
    assert.match(restore.text, /hx-get="\/ranks"/);
  });

  it('TC-06: Unknown routes and unsupported HTTP methods return friendly HTMX 404 page', async () => {
    for (const [method, url] of [['GET', '/nonexistent-route'], ['POST', '/overview'], ['DELETE', '/ranks']]) {
      const r = await get(url, HX, method);
      assert.equal(r.status, 404, `${method} ${url} should return 404`);
      assert.match(r.text, /Page Not Found/);
      assert.match(r.text, /Back to Overview/);
    }
  });

  // ---------------- Requirement 1: Regions & Rpeak ----------------
  it('TC-07: Req 1 — List 43 Eastern & South-Eastern Asia Rpeak matches ground-truth 7,065,209,256.0', async () => {
    const page = await get('/regions', HX);
    assert.equal(page.status, 200);
    const regionId = findOptionValueByLabel(page.text, 'Eastern and South-Eastern Asia (UN SDG)');
    const tbl = await get(`/regions/table?listId=43&regionId=${regionId}&sort=rpeak_desc`, HX);
    assert.equal(tbl.status, 200);
    assert.ok(tbl.text.includes('7,065,209,256.0'), 'Expected exact summed Rpeak including Taiwan');
  });

  it('TC-08: Req 1 — sort=rpeak_desc returns rows strictly ordered descending by Sum Rpeak', async () => {
    const r = await get('/regions/table?listId=all&regionId=all&sort=rpeak_desc', HX);
    assert.equal(r.status, 200);
    const vals = [...r.text.matchAll(/fw-bold text-teal">([\d,]+\.\d)</g)].map((m) => parseNumber(m[1]));
    assert.ok(vals.length >= 100, `Expected >=100 region-list rows, got ${vals.length}`);
    for (let i = 1; i < vals.length; i++) {
      assert.ok(vals[i - 1] >= vals[i], `Not sorted DESC at index ${i}: ${vals[i - 1]} < ${vals[i]}`);
    }
  });

  it('TC-09: Req 1 — nonexistent listId=99999 renders empty-state cleanly (no crash)', async () => {
    const r = await get('/regions/table?listId=99999', HX);
    assert.equal(r.status, 200);
    assert.match(r.text, /No matching Region\/List records found/);
  });

  // ---------------- Requirement 2: Continents Descending ----------------
  it('TC-10: Req 2 — Lists 43, 56 (0 Africa), and 60 each show all 6 continents summing to 500 DESC', async () => {
    for (const listId of [43, 56, 60]) {
      const r = await get(`/continents/table?listId=${listId}`, HX);
      assert.equal(r.status, 200);
      assert.match(r.text, /Total Systems:\s*<strong[^>]*>500<\/strong>/);
      const counts = [...r.text.matchAll(/fw-bold text-teal">([\d,]+)</g)].map((m) => parseNumber(m[1]));
      assert.equal(counts.length, 6, `Expected all 6 continents for list ${listId}, got ${counts.length}`);
      const total = counts.reduce((a, b) => a + b, 0);
      assert.equal(total, 500, `Continent counts must sum to 500 on list ${listId}`);
      for (let i = 1; i < counts.length; i++) {
        assert.ok(counts[i - 1] >= counts[i], `Continent counts not DESC on list ${listId}`);
      }
      if (listId === 56) {
        assert.equal(counts[5], 0, 'Africa should show 0 on List #56');
        assert.match(r.text, /Africa/);
      }
    }
  });

  // ---------------- Requirement 3: Sites by Country ----------------
  it('TC-11: Req 3 — Unified South Korea (21 sites) and Czechia (2 sites) match raw TSV', async () => {
    const page = await get('/sites', HX);
    assert.equal(page.status, 200);
    assert.ok(!page.text.includes('>Korea, South<'), 'Legacy Korea, South should not exist');
    assert.ok(!page.text.includes('>Czech Republic<'), 'Legacy Czech Republic should not exist');

    const skId = findOptionValueByLabel(page.text, 'South Korea');
    const czId = findOptionValueByLabel(page.text, 'Czechia');

    const sk = await get(`/sites/table?countryId=${skId}`, HX);
    assert.equal(sk.status, 200);
    assert.equal(countTableRows(sk.text), 21);

    const cz = await get(`/sites/table?countryId=${czId}`, HX);
    assert.equal(cz.status, 200);
    assert.equal(countTableRows(cz.text), 2);
  });

  it('TC-12: Req 3 — Keyword filter, empty search result, and SQL wildcard % safety', async () => {
    const page = await get('/sites', HX);
    const usId = findOptionValueByLabel(page.text, 'United States');

    const oak = await get(`/sites/table?countryId=${usId}&q=Oak%20Ridge`, HX);
    assert.equal(oak.status, 200);
    assert.match(oak.text, /Oak Ridge National Laboratory/);

    const none = await get(`/sites/table?countryId=${usId}&q=ZZZZ_NONEXISTENT_SITE`, HX);
    assert.equal(none.status, 200);
    assert.match(none.text, /No sites matched your filter/);

    const pct = await get(`/sites/table?countryId=${usId}&q=%25`, HX);
    assert.equal(pct.status, 200);
    assert.match(pct.text, /No sites matched your filter/);

    const underscore = await get(`/sites/table?countryId=${usId}&q=_`, HX);
    assert.equal(underscore.status, 200);
    assert.match(underscore.text, /No sites matched your filter/);
  });

  // ---------------- Requirement 4: Segments & Total Cores ----------------
  it('TC-13: Req 4 — List 60 (legacy numeric codes) US Research cores equal ground-truth 11,425,276', async () => {
    const page = await get('/segments', HX);
    assert.equal(page.status, 200);
    const usId = findOptionValueByLabel(page.text, 'United States');

    const tbl = await get(`/segments/table?countryId=${usId}&listId=60&sort=cores_desc`, HX);
    assert.equal(tbl.status, 200);
    assert.match(tbl.text, /Research/);
    assert.ok(tbl.text.includes('11,425,276'), 'Expected exact Research cores for US List 60');
    assert.ok(!/<td class="fw-semibold">[134567]<\/td>/.test(tbl.text), 'Legacy numeric segment leaked');

    const cores = [...tbl.text.matchAll(/fw-bold text-teal">([\d,]+)</g)].map((m) => parseNumber(m[1]));
    for (let i = 1; i < cores.length; i++) {
      assert.ok(cores[i - 1] >= cores[i], 'Segments not sorted DESC by TotalCores');
    }
  });

  it('TC-14: Req 4 — sort=name_asc orders segments alphabetically A–Z', async () => {
    const page = await get('/segments', HX);
    const usId = findOptionValueByLabel(page.text, 'United States');
    const tbl = await get(`/segments/table?countryId=${usId}&listId=43&sort=name_asc`, HX);
    assert.equal(tbl.status, 200);
    const names = [...tbl.text.matchAll(/<td class="fw-semibold">([^<]+)<\/td>/g)].map((m) => m[1].trim());
    assert.ok(names.length >= 2);
    for (let i = 1; i < names.length; i++) {
      assert.ok(names[i - 1].localeCompare(names[i]) <= 0, `Not alphabetical: ${names[i - 1]} > ${names[i]}`);
    }
  });

  // ---------------- Requirement 5: Rank Range Search & Boundaries ----------------
  it('TC-15: Req 5 — Boundary tests return exact row counts (1..1, 500..500, 1..500, 401..500)', async () => {
    const r1 = await get('/ranks/table?listId=43&minRank=1&maxRank=1', HX);
    assert.equal(r1.status, 200);
    assert.equal(countTableRows(r1.text), 1);
    assert.ok(r1.text.includes('#1'));

    const r500 = await get('/ranks/table?listId=43&minRank=500&maxRank=500', HX);
    assert.equal(r500.status, 200);
    assert.equal(countTableRows(r500.text), 1);
    assert.ok(r500.text.includes('#500'));

    const rAll = await get('/ranks/table?listId=43&minRank=1&maxRank=500', HX);
    assert.equal(rAll.status, 200);
    assert.equal(countTableRows(rAll.text), 500);

    const rTail = await get('/ranks/table?listId=43&minRank=401&maxRank=500', HX);
    assert.equal(rTail.status, 200);
    assert.equal(countTableRows(rTail.text), 100);
  });

  it('TC-16: Req 5 — Invalid rank boundaries return warning alert (never HTTP 500)', async () => {
    const invalidRanges = [
      'minRank=0&maxRank=10',
      'minRank=1&maxRank=501',
      'minRank=20&maxRank=5',
      'minRank=1.5&maxRank=10',
      'minRank=abc&maxRank=10',
      'minRank=1&maxRank=xyz'
    ];
    for (const qs of invalidRanges) {
      const r = await get(`/ranks/table?listId=43&${qs}`, HX);
      assert.equal(r.status, 200, `${qs} should render friendly 200 warning alert`);
      assert.match(r.text, /alert-warning/, `${qs} missing warning alert`);
    }
  });

  // ---------------- Requirement 6 (Creative Feature): Systems & Comparison ----------------
  it('TC-17: Req 6 — System Explorer search, detail timeline, and side-by-side comparison work', async () => {
    const page = await get('/systems', HX);
    assert.equal(page.status, 200);
    assert.match(page.text, /Side-by-Side/);

    const byId = await get('/systems/search?q=180490', HX);
    assert.equal(byId.status, 200);
    assert.ok(byId.text.includes('180490'));

    const byMfg = await get('/systems/search?q=NVIDIA', HX);
    assert.equal(byMfg.status, 200);
    assert.ok(countTableRows(byMfg.text) >= 1);

    const detail = await get('/systems/180490', HX);
    assert.equal(detail.status, 200);
    assert.match(detail.text, /Multi-List Historical Progression/);

    const cmp = await get('/systems/compare?sysA=180490&sysB=180307', HX);
    assert.equal(cmp.status, 200);
    assert.match(cmp.text, /Efficiency \(Rmax \/ Rpeak\)/);
    assert.ok(cmp.text.includes('180490') && cmp.text.includes('180307'));

    const same = await get('/systems/compare?sysA=180490&sysB=180490', HX);
    assert.equal(same.status, 200);
  });

  it('TC-18: Req 6 — Missing systems return 404 (not 500)', async () => {
    const missingDetail = await get('/systems/9999999', HX);
    assert.equal(missingDetail.status, 404);
    const missingCmp = await get('/systems/compare?sysA=180490&sysB=9999999', HX);
    assert.equal(missingCmp.status, 404);
  });

  // ---------------- Security & Defensive Validation ----------------
  it('TC-19: Defensive validation rejects malformed NaN / SQLi / negative / float IDs with HTTP 400', async () => {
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
      '/systems/0',
      '/systems/-5',
      '/systems/180490.5',
      '/systems/180490%20OR%201=1',
      '/systems/compare?sysA=abc&sysB=180490'
    ];
    for (const url of badUrls) {
      const r = await get(url, HX);
      assert.equal(r.status, 400, `${url} should return 400, got ${r.status}`);
      assert.ok(!r.text.includes('Server Error'), `${url} leaked 500 error`);
    }
  });

  it('TC-20: XSS & SQLi payloads in search/query strings are escaped and safely handled', async () => {
    const xssUrls = [
      '/sites/table?countryId=47&q=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
      '/systems?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E',
      '/overview?x=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E'
    ];
    for (const url of xssUrls) {
      const r = await get(url, url.startsWith('/overview') ? {} : HX);
      assert.equal(r.status, 200);
      assert.ok(!r.text.includes('<script>alert(1)</script>'), `Unescaped XSS leaked on ${url}`);
    }
    const sqli = await get('/systems/search?q=%27%20OR%201=1%20--', HX);
    assert.equal(sqli.status, 200);
    assert.ok(!sqli.text.includes('Server Error'));
  });

  // ---------------- UX Sync, Drill-Down, Infinite Scroll & A11y ----------------
  it('TC-21: Filter /table endpoints emit canonical HX-Push-Url headers (never /table)', async () => {
    const checks = [
      ['/regions/table?listId=43&regionId=all&sort=rpeak_desc', /^\/regions\?listId=43&regionId=all&sort=rpeak_desc$/],
      ['/continents/table?listId=43', /^\/continents\?listId=43$/],
      ['/sites/table?countryId=47&q=Oak%20Ridge', /^\/sites\?countryId=47&q=Oak%20Ridge$/],
      ['/segments/table?countryId=47&listId=43&sort=name_asc', /^\/segments\?countryId=47&listId=43&sort=name_asc$/],
      ['/ranks/table?listId=43&minRank=1&maxRank=10', /^\/ranks\?listId=43&minRank=1&maxRank=10$/]
    ];
    for (const [url, expectedRe] of checks) {
      const r = await get(url, HX);
      assert.equal(r.status, 200, `${url} failed`);
      const pushed = r.headers.get('hx-push-url') || '';
      assert.match(pushed, expectedRe, `Bad HX-Push-Url for ${url}: "${pushed}"`);
      assert.ok(!pushed.includes('/table'), `Must not push /table URL: ${pushed}`);
    }
  });

  it('TC-22: Req 3 — Site drill-down (/sites/:id) renders hosted systems and validates bad/missing IDs', async () => {
    const listPage = await get('/sites', HX);
    const linkMatch = listPage.text.match(/href="\/sites\/(\d+)"/);
    assert.ok(linkMatch, 'Expected clickable /sites/:id link in sites table');
    const siteId = linkMatch[1];

    const detail = await get(`/sites/${siteId}`, HX);
    assert.equal(detail.status, 200);
    assert.match(detail.text, /Supercomputers Hosted at This Site/);
    assert.match(detail.text, /href="\/systems\/\d+"/);

    const bad = await get('/sites/abc', HX);
    assert.equal(bad.status, 400);

    const missing = await get('/sites/9999999', HX);
    assert.equal(missing.status, 404);
  });

  it('TC-23: Req 6 — Infinite scroll emits revealed sentinel on offset=0, streams rows on offset=30, rejects bad offset', async () => {
    const first = await get('/systems/search?offset=0', HX);
    assert.equal(first.status, 200);
    assert.match(first.text, /hx-trigger="revealed"/);
    assert.match(first.text, /hx-target="this"/);
    assert.match(first.text, /offset=30/);
    assert.match(first.text, /Total matched:/);

    const next = await get('/systems/search?offset=30', HX);
    assert.equal(next.status, 200);
    assert.ok(!next.text.includes('panel-header'), 'offset>0 should return raw <tr> batch, not full panel');
    assert.match(next.text, /<tr[\s>]/);
    assert.match(next.text, /offset=60/);

    for (const badOffset of ['-1', 'abc', '1.5', '01']) {
      const r = await get(`/systems/search?offset=${badOffset}`, HX);
      assert.equal(r.status, 400, `offset=${badOffset} should return 400`);
    }
  });

  it('TC-24: Req 6 — Compare supports systems outside top 150 and shows same-system alert', async () => {
    const ranks = await get('/ranks/table?listId=43&minRank=220&maxRank=225', HX);
    const idMatch = ranks.text.match(/href="\/systems\/(\d+)"/);
    assert.ok(idMatch, 'Expected system ID around rank 220');
    const lowerRankId = idMatch[1];

    const cmp = await get(`/systems/compare?sysA=180490&sysB=${lowerRankId}`, HX);
    assert.equal(cmp.status, 200);
    assert.ok(cmp.text.includes(lowerRankId), 'Expected lower-ranked system in comparison');

    const same = await get('/systems/compare?sysA=180490&sysB=180490', HX);
    assert.equal(same.status, 200);
    assert.match(same.text, /alert-info/);
    assert.match(same.text, /same supercomputer/i);
  });

  it('TC-25: A11y & CSP hygiene — all labels pair for/id, zero duplicate IDs, zero inline scripts on shell', async () => {
    const shell = await get('/');
    assert.equal(shell.status, 200);
    assert.match(shell.text, /<script src="\/client\.js"/);
    assert.ok(!shell.text.includes('1. Rpeak'), 'Navbar should not contain numbered homework labels');
    const inlineScripts = [...shell.text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)];
    assert.equal(inlineScripts.length, 0, 'Shell must contain zero inline <script> tags under strict CSP');

    const overviewCheck = await get('/overview', HX);
    assert.ok(!overviewCheck.text.includes('Requirement 1') && !overviewCheck.text.includes('Creative Feature'), 'Overview should use domain labels, not homework labels');

    const pages = ['/overview', '/regions', '/continents', '/sites', '/segments', '/ranks', '/systems'];
    for (const p of pages) {
      const r = await get(p, HX);
      assert.equal(r.status, 200, `${p} failed`);
      const ids = [...r.text.matchAll(/(?:^|[\s<])id="([^"]+)"/g)].map((m) => m[1]);
      const idSet = new Set(ids);
      assert.equal(ids.length, idSet.size, `Duplicate HTML id found on ${p}`);

      const labels = [...r.text.matchAll(/<label\b([^>]*)>/gi)].map((m) => m[1]);
      for (const attrs of labels) {
        const forMatch = attrs.match(/\bfor="([^"]+)"/i);
        assert.ok(forMatch, `Label missing for="..." on ${p}: <label ${attrs}>`);
        assert.ok(idSet.has(forMatch[1]), `Label for="${forMatch[1]}" has no matching id on ${p}`);
      }
    }
  });

  // ---------------- Edge-Case & Regression Tests ----------------
  it('TC-26: HX GET / returns 200 Overview and direct hits on partial routes redirect 302 to parent page', async () => {
    const hxRoot = await get('/', HX);
    assert.equal(hxRoot.status, 200);
    assert.match(hxRoot.text, /Global Supercomputing/);

    const directChecks = [
      ['/regions/table?listId=43', '/regions?listId=43'],
      ['/systems/search?q=Frontier&offset=30', '/systems?q=Frontier'],
      ['/systems/compare?sysA=180490&sysB=180307', '/systems']
    ];
    for (const [url, expectedLoc] of directChecks) {
      const res = await fetch(BASE + url, { redirect: 'manual' });
      assert.equal(res.status, 302, `${url} should redirect 302, got ${res.status}`);
      assert.equal(res.headers.get('location'), expectedLoc);
    }
  });

  it('TC-27: Parameter pollution (?q=a&q=b) and 5,000-char q never trigger HTTP 500', async () => {
    const hppUrls = [
      '/sites?countryId=47&q=a&q=b',
      '/sites/table?countryId=47&q=a&q=b',
      '/systems?q=a&q=b',
      '/systems/search?q=a&q=b',
      `/systems/search?q=${'A'.repeat(5000)}`
    ];
    for (const url of hppUrls) {
      const r = await get(url, HX);
      assert.equal(r.status, 200, `${url.slice(0, 50)} should return 200, got ${r.status}`);
      assert.ok(!r.text.includes('Server Error'));
    }
    const longRes = await get(`/systems/search?q=${'A'.repeat(5000)}`, HX);
    assert.ok((longRes.headers.get('hx-push-url') || '').length <= 160, 'HX-Push-Url must be bounded');
  });

  it('TC-28: Escaped LIKE wildcards (_, %) on /systems/search match literally & /systems payload stays compact', async () => {
    const under = await get('/systems/search?q=_', HX);
    assert.equal(under.status, 200);
    assert.ok(!under.text.includes('1,516'), 'Unescaped _ matched all 1,516 systems');

    const pct = await get('/systems/search?q=%25', HX);
    assert.equal(pct.status, 200);
    assert.ok(!pct.text.includes('1,516'), 'Unescaped % matched all 1,516 systems');

    const systemsPage = await get('/systems', HX);
    assert.equal(systemsPage.status, 200);
    const bytes = Buffer.byteLength(systemsPage.text);
    assert.ok(bytes < 70000, `/systems HTML too large: ${bytes} bytes`);
    assert.match(systemsPage.text, /id="compare-results"[^>]*hx-target="this"/);
    assert.match(systemsPage.text, /data-pick-slot="a"/);
    assert.match(systemsPage.text, /data-pick-slot="b"/);
  });

  it('TC-29: Branded 404 consistency on /systems/:id, clickable site links, and raw TSV anomaly footnote', async () => {
    const missingSys = await get('/systems/9999999', HX);
    assert.equal(missingSys.status, 404);
    assert.match(missingSys.text, /Page Not Found/);
    assert.match(missingSys.text, /Back to Overview/);

    const overview = await get('/overview', HX);
    assert.match(overview.text, /href="\/sites\/\d+"/);

    const ranks = await get('/ranks/table?listId=43&minRank=1&maxRank=5', HX);
    assert.match(ranks.text, /href="\/sites\/\d+"/);

    const anomaly = await get('/systems/179801', HX);
    assert.equal(anomaly.status, 200);
    assert.match(anomaly.text, /Sugon TC6000/);
    assert.match(anomaly.text, /Rmax &gt; Rpeak/);
    assert.match(anomaly.text, /In the official source TSV/);
  });

  it('TC-30: Nonexistent positive-int IDs show explicit Not Found labels and deep-link compare works', async () => {
    const regions = await get('/regions?listId=99999&regionId=99999', HX);
    assert.equal(regions.status, 200);
    assert.match(regions.text, /Unknown List #99999 \(Not Found\)/);
    assert.match(regions.text, /Unknown Region #99999 \(Not Found\)/);

    const continents = await get('/continents?listId=99999', HX);
    assert.equal(continents.status, 200);
    assert.match(continents.text, /Unknown List #99999 \(Not Found\)/);
    assert.match(continents.text, /List #99999 \(Not Found\)/);

    const sites = await get('/sites?countryId=99999', HX);
    assert.equal(sites.status, 200);
    assert.match(sites.text, /Unknown Country #99999 \(Not Found\)/);
    assert.match(sites.text, /Country #99999 \(Not Found\)/);

    const segments = await get('/segments?countryId=99999&listId=99999', HX);
    assert.equal(segments.status, 200);
    assert.match(segments.text, /Unknown Country #99999 \(Not Found\)/);
    assert.match(segments.text, /Unknown List #99999 \(Not Found\)/);
    assert.match(segments.text, /Country #99999 \(Not Found\) — List #99999 \(Not Found\)/);

    const ranks = await get('/ranks?listId=99999&minRank=1&maxRank=10', HX);
    assert.equal(ranks.status, 200);
    assert.match(ranks.text, /Unknown List #99999 \(Not Found\)/);
    assert.match(ranks.text, /List #99999 \(Not Found\) — Ranks #1 to #10/);

    const deepCmp = await get('/systems?sysA=180490&sysB=179801', HX);
    assert.equal(deepCmp.status, 200);
    assert.match(deepCmp.text, /id="compare-sys-a"[^>]*value="180490"/);
    assert.match(deepCmp.text, /id="compare-sys-b"[^>]*value="179801"/);
    assert.match(deepCmp.text, /sysA=180490&amp;sysB=179801/);
  });

  it('TC-31: Concurrency stress test (40 parallel requests) returns 100% HTTP 200', async () => {
    const urls = [
      '/health', '/overview', '/regions', '/regions/table?listId=43',
      '/continents/table?listId=60', '/sites/48553', '/segments/table?countryId=47&listId=43',
      '/ranks/table?listId=43&minRank=1&maxRank=25', '/systems', '/systems/compare?sysA=180490&sysB=180307'
    ];
    const responses = await Promise.all(
      Array.from({ length: 40 }, (_, i) => get(urls[i % urls.length], HX))
    );
    for (const r of responses) {
      assert.equal(r.status, 200, `Unexpected status ${r.status} under concurrency`);
      assert.ok(!r.text.includes('Server Error'), 'Server Error surfaced under concurrency');
    }
  });
});
