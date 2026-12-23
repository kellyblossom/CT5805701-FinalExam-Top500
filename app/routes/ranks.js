const express = require('express');
const { formatListLabel } = require('../config');

const router = express.Router();

function parseRange(minRaw, maxRaw) {
  const minRank = minRaw === undefined || minRaw === '' ? 1 : Number(minRaw);
  const maxRank = maxRaw === undefined || maxRaw === '' ? 25 : Number(maxRaw);

  if (!Number.isInteger(minRank) || !Number.isInteger(maxRank)) {
    return { error: 'Rank bounds must be whole numbers between 1 and 500.' };
  }
  if (minRank < 1 || maxRank > 500 || minRank > maxRank) {
    return { error: 'Please specify a valid range where 1 ≤ Min Rank ≤ Max Rank ≤ 500.' };
  }
  return { minRank, maxRank };
}

async function queryRanks(pool, { listId, minRank, maxRank }) {
  const [rows] = await pool.query(`
    SELECT
      r.RankPos,
      r.SystemID,
      r.ComputerSpec,
      r.Rmax,
      r.Rpeak,
      r.TotalCores,
      r.YearAppear,
      m.ManufacturerName,
      seg.SegmentName,
      s.SiteName,
      c.CountryName
    FROM Rankings r
    JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
    JOIN Segments seg    ON seg.SegmentID    = r.SegmentID
    JOIN Sites s         ON s.SiteID         = r.SiteID
    JOIN Countries c     ON c.CountryID      = s.CountryID
    WHERE r.ListID = ? AND r.RankPos BETWEEN ? AND ?
    ORDER BY r.RankPos ASC
  `, [Number(listId), minRank, maxRank]);

  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [Number(listId)]);
  return {
    rows,
    minRank,
    maxRank,
    selectedListLabel: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : ''
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    const selectedList = req.query.listId ? Number(req.query.listId) : lists[0].ListID;
    const parsed = parseRange(req.query.minRank, req.query.maxRank);

    if (parsed.error) {
      return res.render('ranks', {
        lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
        selectedList,
        minRank: req.query.minRank || 1,
        maxRank: req.query.maxRank || 25,
        error: parsed.error,
        rows: []
      });
    }

    const data = await queryRanks(pool, { listId: selectedList, ...parsed });
    res.render('ranks', {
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
      return res.render('partials/ranks_table', { error: 'Invalid List selection.', rows: [] });
    }
    const parsed = parseRange(req.query.minRank, req.query.maxRank);
    if (parsed.error) {
      return res.render('partials/ranks_table', { error: parsed.error, rows: [] });
    }
    const data = await queryRanks(pool, { listId, ...parsed });
    res.render('partials/ranks_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
