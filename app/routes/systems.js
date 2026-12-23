const express = require('express');
const { formatListLabel } = require('../config');

const router = express.Router();

async function searchSystems(pool, keyword) {
  const trimmed = (keyword || '').trim();
  const params = [];
  let whereSql = '';
  if (trimmed) {
    whereSql = 'WHERE sys.LatestComputer LIKE ? OR CAST(sys.SystemID AS CHAR) LIKE ? OR m.ManufacturerName LIKE ?';
    const like = `%${trimmed}%`;
    params.push(like, like, like);
  }

  const [rows] = await pool.query(`
    SELECT
      sys.SystemID,
      sys.LatestComputer,
      sys.FirstYearAppear,
      COUNT(r.ListID) AS ListAppearances,
      MIN(r.RankPos) AS BestRank,
      MAX(r.Rmax) AS PeakRmax,
      MAX(r.Rpeak) AS PeakRpeak,
      MAX(r.TotalCores) AS PeakCores,
      SUBSTRING_INDEX(GROUP_CONCAT(c.CountryName ORDER BY l.ListYear DESC, l.ListMonth DESC SEPARATOR '||'), '||', 1) AS LatestCountry,
      SUBSTRING_INDEX(GROUP_CONCAT(m.ManufacturerName ORDER BY l.ListYear DESC, l.ListMonth DESC SEPARATOR '||'), '||', 1) AS LatestManufacturer
    FROM Systems sys
    JOIN Rankings r      ON r.SystemID       = sys.SystemID
    JOIN Lists l         ON l.ListID         = r.ListID
    JOIN Sites s         ON s.SiteID         = r.SiteID
    JOIN Countries c     ON c.CountryID      = s.CountryID
    JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
    ${whereSql}
    GROUP BY sys.SystemID, sys.LatestComputer, sys.FirstYearAppear
    ORDER BY BestRank ASC, PeakRmax DESC
    LIMIT 60
  `, params);

  return rows;
}

async function getSystemSummary(pool, systemId) {
  const [[sys]] = await pool.query(`
    SELECT
      sys.SystemID,
      sys.LatestComputer,
      sys.FirstYearAppear,
      COUNT(r.ListID) AS Appearances,
      MIN(r.RankPos) AS BestRank,
      MAX(r.RankPos) AS WorstRank,
      MAX(r.Rmax) AS PeakRmax,
      MAX(r.Rpeak) AS PeakRpeak,
      MAX(r.TotalCores) AS PeakCores,
      MIN(l.ListYear * 100 + l.ListMonth) AS FirstListKey,
      MAX(l.ListYear * 100 + l.ListMonth) AS LastListKey
    FROM Systems sys
    JOIN Rankings r ON r.SystemID = sys.SystemID
    JOIN Lists l    ON l.ListID   = r.ListID
    WHERE sys.SystemID = ?
    GROUP BY sys.SystemID, sys.LatestComputer, sys.FirstYearAppear
  `, [Number(systemId)]);

  if (!sys) return null;

  const [[latestSnap]] = await pool.query(`
    SELECT m.ManufacturerName, seg.SegmentName, s.SiteName, c.CountryName, r.Rmax, r.Rpeak
    FROM Rankings r
    JOIN Lists l         ON l.ListID         = r.ListID
    JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
    JOIN Segments seg    ON seg.SegmentID    = r.SegmentID
    JOIN Sites s         ON s.SiteID         = r.SiteID
    JOIN Countries c     ON c.CountryID      = s.CountryID
    WHERE r.SystemID = ?
    ORDER BY l.ListYear DESC, l.ListMonth DESC
    LIMIT 1
  `, [Number(systemId)]);

  return {
    ...sys,
    ...latestSnap,
    EfficiencyPct: sys.PeakRpeak ? ((Number(sys.PeakRmax) / Number(sys.PeakRpeak)) * 100).toFixed(1) : '0.0'
  };
}

// Main Explorer page + Side-by-Side Comparison selector
router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const keyword = req.query.q || '';
    const rows = await searchSystems(pool, keyword);
    const [compareOptions] = await pool.query(`
      SELECT sys.SystemID, sys.LatestComputer, MIN(r.RankPos) AS BestRank
      FROM Systems sys
      JOIN Rankings r ON r.SystemID = sys.SystemID
      GROUP BY sys.SystemID, sys.LatestComputer
      ORDER BY BestRank ASC, sys.SystemID DESC
      LIMIT 150
    `);

    const defaultA = compareOptions[0] ? compareOptions[0].SystemID : null;
    const defaultB = compareOptions[1] ? compareOptions[1].SystemID : defaultA;

    res.render('systems', {
      keyword,
      rows,
      compareOptions: compareOptions.map((o) => ({
        SystemID: o.SystemID,
        label: `#${o.BestRank} — ${o.LatestComputer.slice(0, 58)}${o.LatestComputer.length > 58 ? '…' : ''} (ID ${o.SystemID})`
      })),
      defaultA,
      defaultB
    });
  } catch (err) {
    next(err);
  }
});

// HTMX Active Search fragment
router.get('/search', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const rows = await searchSystems(pool, req.query.q || '');
    res.render('partials/systems_list', { rows });
  } catch (err) {
    next(err);
  }
});

// HTMX Side-by-Side Comparison fragment (MUST be declared before /:id)
router.get('/compare', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const idA = Number(req.query.sysA);
    const idB = Number(req.query.sysB);
    if (!Number.isInteger(idA) || !Number.isInteger(idB)) {
      return res.render('partials/compare_result', { error: 'Please select two valid supercomputers.' });
    }
    const [a, b] = await Promise.all([
      getSystemSummary(pool, idA),
      getSystemSummary(pool, idB)
    ]);
    if (!a || !b) {
      return res.render('partials/compare_result', { error: 'One or both selected systems were not found.' });
    }
    res.render('partials/compare_result', {
      a,
      b,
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
    const systemId = Number(req.params.id);
    if (!Number.isInteger(systemId)) {
      return res.status(404).send('<div class="alert alert-warning m-3">Invalid System ID.</div>');
    }

    const summary = await getSystemSummary(pool, systemId);
    if (!summary) {
      return res.status(404).send('<div class="alert alert-warning m-3">Supercomputer not found.</div>');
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
        EfficiencyPct: row.Rpeak ? ((Number(row.Rmax) / Number(row.Rpeak)) * 100).toFixed(1) : '0.0'
      };
    }).reverse();

    res.render('system_detail', {
      summary,
      history: enrichedHistory
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
