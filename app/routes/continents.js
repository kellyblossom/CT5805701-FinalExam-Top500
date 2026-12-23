const express = require('express');
const { formatListLabel } = require('../config');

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
  `, [Number(listId)]);

  const totalCount = rows.reduce((sum, r) => sum + Number(r.SystemCount), 0);
  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [Number(listId)]);

  return {
    rows: rows.map((row) => ({
      ...row,
      sharePct: totalCount ? ((Number(row.SystemCount) / totalCount) * 100).toFixed(1) : '0.0'
    })),
    totalCount,
    selectedListLabel: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : `List #${listId}`
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    const selectedList = req.query.listId ? Number(req.query.listId) : lists[0].ListID;
    const data = await queryContinents(pool, selectedList);

    res.render('continents', {
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      selectedList,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const listId = Number(req.query.listId);
    if (!Number.isInteger(listId)) {
      return res.status(400).send('<div class="alert alert-warning">Invalid List ID.</div>');
    }
    const data = await queryContinents(pool, listId);
    res.render('partials/continents_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
