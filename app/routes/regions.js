const express = require('express');
const { formatListLabel } = require('../config');

const router = express.Router();

async function queryRegionsData(pool, { listId, regionId, sort }) {
  const params = [];
  const clauses = [];

  if (listId && listId !== 'all') {
    clauses.push('r.ListID = ?');
    params.push(Number(listId));
  }
  if (regionId && regionId !== 'all') {
    clauses.push('rg.RegionID = ?');
    params.push(Number(regionId));
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const orderSql = sort === 'rpeak_desc'
    ? 'ORDER BY TotalRpeak DESC, l.ListYear DESC, l.ListMonth DESC'
    : 'ORDER BY l.ListYear DESC, l.ListMonth DESC, TotalRpeak DESC';

  const [rows] = await pool.query(`
    SELECT
      l.ListID,
      l.ListYear,
      l.ListMonth,
      rg.RegionID,
      rg.RegionName,
      COUNT(*) AS SystemCount,
      SUM(r.Rpeak) AS TotalRpeak,
      SUM(r.Rmax) AS TotalRmax,
      SUM(r.TotalCores) AS TotalCores
    FROM Rankings r
    JOIN Lists l      ON l.ListID    = r.ListID
    JOIN Sites s      ON s.SiteID    = r.SiteID
    JOIN Countries c  ON c.CountryID = s.CountryID
    JOIN Regions rg   ON rg.RegionID = c.RegionID
    ${whereSql}
    GROUP BY l.ListID, l.ListYear, l.ListMonth, rg.RegionID, rg.RegionName
    ${orderSql}
  `, params);

  const maxRpeak = rows.reduce((m, row) => Math.max(m, Number(row.TotalRpeak) || 0), 0);
  const grandTotalRpeak = rows.reduce((sum, row) => sum + (Number(row.TotalRpeak) || 0), 0);

  return {
    rows: rows.map((row) => ({
      ...row,
      ListLabel: formatListLabel(row.ListID, row.ListYear, row.ListMonth),
      barPct: maxRpeak ? ((Number(row.TotalRpeak) / maxRpeak) * 100).toFixed(1) : '0.0'
    })),
    grandTotalRpeak,
    rowCount: rows.length
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    const [regions] = await pool.query('SELECT RegionID, RegionName FROM Regions ORDER BY RegionName ASC');

    const selectedList = req.query.listId || 'all';
    const selectedRegion = req.query.regionId || 'all';
    const sort = req.query.sort === 'rpeak_desc' ? 'rpeak_desc' : 'list_desc';

    const data = await queryRegionsData(pool, { listId: selectedList, regionId: selectedRegion, sort });

    res.render('regions', {
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      regions,
      selectedList,
      selectedRegion,
      sort,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const selectedList = req.query.listId || 'all';
    const selectedRegion = req.query.regionId || 'all';
    const sort = req.query.sort === 'rpeak_desc' ? 'rpeak_desc' : 'list_desc';

    const data = await queryRegionsData(pool, { listId: selectedList, regionId: selectedRegion, sort });
    res.render('partials/regions_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
