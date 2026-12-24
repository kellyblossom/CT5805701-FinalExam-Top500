const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt } = require('../utils/validate');

const router = express.Router();

async function queryRegionsData(pool, { listId, regionId, sort }) {
  const params = [];
  const clauses = [];

  if (listId && listId !== 'all') {
    clauses.push('r.ListID = ?');
    params.push(listId);
  }
  if (regionId && regionId !== 'all') {
    clauses.push('rg.RegionID = ?');
    params.push(regionId);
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

function parseFilters(query) {
  const rawList = query.listId === undefined || query.listId === '' ? 'all' : String(query.listId);
  const rawRegion = query.regionId === undefined || query.regionId === '' ? 'all' : String(query.regionId);
  const listId = rawList === 'all' ? 'all' : parsePositiveInt(rawList);
  const regionId = rawRegion === 'all' ? 'all' : parsePositiveInt(rawRegion);
  if (listId === null) return { error: 'Invalid List ID parameter.' };
  if (regionId === null) return { error: 'Invalid Region ID parameter.' };
  const sort = query.sort === 'rpeak_desc' ? 'rpeak_desc' : 'list_desc';
  return { listId, regionId, sort };
}

router.get('/', async (req, res, next) => {
  try {
    const parsed = parseFilters(req.query);
    if (parsed.error) {
      return res.status(400).send(`<div class="alert alert-warning m-3">${parsed.error}</div>`);
    }

    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    const [regions] = await pool.query('SELECT RegionID, RegionName FROM Regions ORDER BY RegionName ASC');
    const data = await queryRegionsData(pool, parsed);
    const unknownList = parsed.listId !== 'all' && !lists.some((l) => l.ListID === parsed.listId);
    const unknownRegion = parsed.regionId !== 'all' && !regions.some((r) => r.RegionID === parsed.regionId);

    res.render('regions', {
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      regions,
      selectedList: String(parsed.listId),
      selectedRegion: String(parsed.regionId),
      unknownList,
      unknownRegion,
      sort: parsed.sort,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const parsed = parseFilters(req.query);
    if (parsed.error) {
      return res.status(400).send(`<div class="alert alert-warning mb-0">${parsed.error}</div>`);
    }
    const pool = req.app.locals.pool;
    const data = await queryRegionsData(pool, parsed);
    res.setHeader('HX-Push-Url', `/regions?listId=${parsed.listId}&regionId=${parsed.regionId}&sort=${parsed.sort}`);
    res.render('partials/regions_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
