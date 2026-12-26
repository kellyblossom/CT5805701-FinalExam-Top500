const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt, parseNonNegativeInt, normalizeSearchQuery, escapeLike } = require('../utils/validate');

const router = express.Router();
const PAGE_SIZE = 30;

// Uses the v_SystemSummary SQL VIEW (derived strictly from 3NF Rankings — zero redundant storage)
async function searchSystems(pool, keyword, offset = 0) {
  const trimmed = normalizeSearchQuery(keyword);
  const params = [];
  let whereSql = '';
  if (trimmed) {
    whereSql = "WHERE LatestComputer LIKE ? ESCAPE '\\\\' OR CAST(SystemID AS CHAR) LIKE ? ESCAPE '\\\\' OR LatestManufacturer LIKE ? ESCAPE '\\\\'";
    const like = `%${escapeLike(trimmed)}%`;
    params.push(like, like, like);
  }

  const [rawRows] = await pool.query(`
    SELECT
      SystemID,
      LatestComputer,
      FirstYearAppear,
      Appearances AS ListAppearances,
      BestRank,
      PeakRmax,
      PeakRpeak,
      PeakCores,
      LatestCountry,
      LatestManufacturer
    FROM v_SystemSummary
    ${whereSql}
    ORDER BY BestRank ASC, PeakRmax DESC
    LIMIT ? OFFSET ?
  `, [...params, PAGE_SIZE + 1, offset]);

  const hasMore = rawRows.length > PAGE_SIZE;
  const rows = hasMore ? rawRows.slice(0, PAGE_SIZE) : rawRows;
  const nextOffset = offset + rows.length;

  let totalCount = null;
  if (offset === 0) {
    const [[cntRow]] = await pool.query(
      `SELECT COUNT(*) AS total FROM v_SystemSummary ${whereSql}`,
      params
    );
    totalCount = Number(cntRow.total || 0);
  }

  return {
    rows,
    hasMore,
    nextOffset,
    totalCount,
    encodedKeyword: encodeURIComponent(trimmed)
  };
}

async function getSystemSummary(pool, systemId) {
  const [[sys]] = await pool.query(`
    SELECT
      SystemID,
      LatestComputer,
      FirstYearAppear,
      Appearances,
      BestRank,
      WorstRank,
      PeakRmax,
      PeakRpeak,
      PeakCores,
      LatestManufacturer AS ManufacturerName,
      LatestSegment      AS SegmentName,
      LatestSite         AS SiteName,
      LatestCountry      AS CountryName,
      (
        SELECT r.SiteID
        FROM Rankings r
        JOIN Lists l ON l.ListID = r.ListID
        WHERE r.SystemID = ?
        ORDER BY l.ListYear DESC, l.ListMonth DESC, r.RankPos ASC
        LIMIT 1
      ) AS SiteID
    FROM v_SystemSummary
    WHERE SystemID = ?
  `, [systemId, systemId]);

  if (!sys) return null;

  return {
    ...sys,
    hasRawAnomaly: Number(sys.PeakRmax) > Number(sys.PeakRpeak),
    EfficiencyPct: sys.PeakRpeak ? ((Number(sys.PeakRmax) / Number(sys.PeakRpeak)) * 100).toFixed(1) : '0.0'
  };
}

// Main Explorer page + Side-by-Side Comparison selector (compact top-150 datalist + +A/+B picks for all 1,516 systems)
router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const keyword = normalizeSearchQuery(req.query.q);
    const pageData = await searchSystems(pool, keyword, 0);
    const [compareOptions] = await pool.query(`
      SELECT SystemID, LatestComputer, BestRank
      FROM v_SystemSummary
      ORDER BY BestRank ASC, SystemID DESC
      LIMIT 150
    `);

    const queryA = parsePositiveInt(req.query.sysA);
    const queryB = parsePositiveInt(req.query.sysB);
    const defaultA = queryA || (compareOptions[0] ? compareOptions[0].SystemID : '');
    const defaultB = queryB || (compareOptions[1] ? compareOptions[1].SystemID : defaultA);

    res.render('systems', {
      keyword,
      ...pageData,
      compareOptions: compareOptions.map((o) => ({
        SystemID: o.SystemID,
        label: `#${o.BestRank} ${o.LatestComputer.slice(0, 44)}${o.LatestComputer.length > 44 ? '…' : ''}`
      })),
      defaultA,
      defaultB
    });
  } catch (err) {
    next(err);
  }
});

// HTMX Active Search & Infinite Scroll fragment
router.get('/search', async (req, res, next) => {
  try {
    const rawOffset = req.query.offset;
    const offset = rawOffset === undefined || rawOffset === '' ? 0 : parseNonNegativeInt(rawOffset);
    if (offset === null) {
      return res.status(400).send('<div class="alert alert-warning mb-0">Invalid offset parameter.</div>');
    }

    const pool = req.app.locals.pool;
    const keyword = normalizeSearchQuery(req.query.q);
    const pageData = await searchSystems(pool, keyword, offset);

    if (offset === 0) {
      res.setHeader('HX-Push-Url', keyword ? `/systems?q=${encodeURIComponent(keyword)}` : '/systems');
      return res.render('partials/systems_list', { ...pageData });
    }
    return res.render('partials/systems_rows', { ...pageData });
  } catch (err) {
    next(err);
  }
});

// HTMX Side-by-Side Comparison fragment (MUST be declared before /:id)
router.get('/compare', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const idA = parsePositiveInt(req.query.sysA);
    const idB = parsePositiveInt(req.query.sysB);
    if (idA === null || idB === null) {
      return res.status(400).render('partials/compare_result', { error: 'Please select two valid numeric System IDs.' });
    }
    const [a, b] = await Promise.all([
      getSystemSummary(pool, idA),
      getSystemSummary(pool, idB)
    ]);
    if (!a || !b) {
      return res.status(404).render('partials/compare_result', { error: 'One or both selected systems were not found.' });
    }
    res.render('partials/compare_result', {
      a,
      b,
      sameSystem: idA === idB,
      maxRmax: Math.max(Number(a.PeakRmax), Number(b.PeakRmax)) || 1,
      maxRpeak: Math.max(Number(a.PeakRpeak), Number(b.PeakRpeak)) || 1,
      maxCores: Math.max(Number(a.PeakCores), Number(b.PeakCores)) || 1
    });
  } catch (err) {
    next(err);
  }
});

// Individual Supercomputer Detail & Multi-List Historical Progression
router.get('/:id', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const systemId = parsePositiveInt(req.params.id);
    if (systemId === null) {
      return res.status(400).send('<div class="alert alert-warning m-3">Invalid System ID.</div>');
    }

    const summary = await getSystemSummary(pool, systemId);
    if (!summary) {
      return res.status(404).render('not_found', { path: req.originalUrl });
    }

    const [history] = await pool.query(`
      SELECT
        l.ListID,
        l.ListYear,
        l.ListMonth,
        r.RankPos,
        r.Rmax,
        r.Rpeak,
        r.TotalCores,
        r.ComputerSpec,
        m.ManufacturerName,
        seg.SegmentName,
        r.SiteID,
        s.SiteName,
        c.CountryName
      FROM Rankings r
      JOIN Lists l         ON l.ListID         = r.ListID
      JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
      JOIN Segments seg    ON seg.SegmentID    = r.SegmentID
      JOIN Sites s         ON s.SiteID         = r.SiteID
      JOIN Countries c     ON c.CountryID      = s.CountryID
      WHERE r.SystemID = ?
      ORDER BY l.ListYear ASC, l.ListMonth ASC
    `, [systemId]);

    const enrichedHistory = history.map((row, idx) => {
      const prev = idx > 0 ? history[idx - 1] : null;
      return {
        ...row,
        ListLabel: formatListLabel(row.ListID, row.ListYear, row.ListMonth),
        PrevRank: prev ? prev.RankPos : null,
        isRawAnomaly: Number(row.Rmax) > Number(row.Rpeak),
        EfficiencyPct: row.Rpeak ? ((Number(row.Rmax) / Number(row.Rpeak)) * 100).toFixed(1) : '0.0'
      };
    }).reverse();

    const hasHistoryAnomaly = enrichedHistory.some((row) => row.isRawAnomaly);

    res.render('system_detail', {
      summary,
      history: enrichedHistory,
      hasHistoryAnomaly
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
