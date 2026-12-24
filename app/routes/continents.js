const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt } = require('../utils/validate');

const router = express.Router();

async function queryContinents(pool, listId) {
  const [rows] = await pool.query(`
    SELECT
      ct.ContinentName,
      COUNT(*) AS SystemCount,
      SUM(r.Rpeak) AS TotalRpeak,
      SUM(r.Rmax) AS TotalRmax,
      SUM(r.TotalCores) AS TotalCores
    FROM Rankings r
    JOIN Sites s       ON s.SiteID      = r.SiteID
    JOIN Countries c   ON c.CountryID   = s.CountryID
    JOIN Continents ct ON ct.ContinentID = c.ContinentID
    WHERE r.ListID = ?
    GROUP BY ct.ContinentID, ct.ContinentName
    ORDER BY SystemCount DESC, TotalRpeak DESC
  `, [listId]);

  const totalCount = rows.reduce((sum, r) => sum + Number(r.SystemCount), 0);
  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [listId]);

  return {
    rows: rows.map((row) => ({
      ...row,
      sharePct: totalCount ? ((Number(row.SystemCount) / totalCount) * 100).toFixed(1) : '0.0'
    })),
    totalCount,
    selectedListLabel: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : `List #${listId} (Not Found)`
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
