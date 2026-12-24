const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt } = require('../utils/validate');

const router = express.Router();

async function queryContinents(pool, listId) {
  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [listId]);
  if (!listMeta) {
    return {
      rows: [],
      totalCount: 0,
      selectedListLabel: `List #${listId} (Not Found)`
    };
  }

  // LEFT JOIN from Continents so lists with 0 systems in a continent (e.g. Africa in Lists #56/#57) still show all 6 continents
  const [rows] = await pool.query(`
    SELECT
      ct.ContinentName,
      COUNT(r.SystemID) AS SystemCount,
      COALESCE(SUM(r.Rpeak), 0) AS TotalRpeak,
      COALESCE(SUM(r.Rmax), 0) AS TotalRmax,
      COALESCE(SUM(r.TotalCores), 0) AS TotalCores
    FROM Continents ct
    LEFT JOIN Countries c ON c.ContinentID = ct.ContinentID
    LEFT JOIN Sites s     ON s.CountryID   = c.CountryID
    LEFT JOIN Rankings r  ON r.SiteID      = s.SiteID AND r.ListID = ?
    GROUP BY ct.ContinentID, ct.ContinentName
    ORDER BY SystemCount DESC, TotalRpeak DESC, ct.ContinentName ASC
  `, [listId]);

  const totalCount = rows.reduce((sum, r) => sum + Number(r.SystemCount), 0);

  return {
    rows: rows.map((row) => ({
      ...row,
      sharePct: totalCount ? ((Number(row.SystemCount) / totalCount) * 100).toFixed(1) : '0.0'
    })),
    totalCount,
    selectedListLabel: formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth)
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    if (lists.length === 0) {
      return res.render('continents', {
        lists: [],
        selectedList: '',
        rows: [],
        totalCount: 0,
        selectedListLabel: 'No Lists Loaded'
      });
    }
    let selectedList = lists[0].ListID;
    if (req.query.listId !== undefined && req.query.listId !== '') {
      selectedList = parsePositiveInt(req.query.listId);
      if (selectedList === null) {
        return res.status(400).send('<div class="alert alert-warning m-3">Invalid List ID parameter.</div>');
      }
    }
    const data = await queryContinents(pool, selectedList);
    const unknownList = !lists.some((l) => l.ListID === selectedList);

    res.render('continents', {
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      selectedList,
      unknownList,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const listId = parsePositiveInt(req.query.listId);
    if (listId === null) {
      return res.status(400).send('<div class="alert alert-warning">Invalid List ID parameter.</div>');
    }
    const pool = req.app.locals.pool;
    const data = await queryContinents(pool, listId);
    res.setHeader('HX-Push-Url', `/continents?listId=${listId}`);
    res.render('partials/continents_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
