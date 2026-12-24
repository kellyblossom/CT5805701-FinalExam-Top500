const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt } = require('../utils/validate');

const router = express.Router();

function parseRange(minRaw, maxRaw) {
  const minRank = minRaw === undefined || minRaw === '' ? 1 : parsePositiveInt(minRaw);
  const maxRank = maxRaw === undefined || maxRaw === '' ? 25 : parsePositiveInt(maxRaw);

  if (minRank === null || maxRank === null) {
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
      r.SiteID,
      s.SiteName,
      c.CountryName
    FROM Rankings r
    JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
    JOIN Segments seg    ON seg.SegmentID    = r.SegmentID
    JOIN Sites s         ON s.SiteID         = r.SiteID
    JOIN Countries c     ON c.CountryID      = s.CountryID
    WHERE r.ListID = ? AND r.RankPos BETWEEN ? AND ?
    ORDER BY r.RankPos ASC
  `, [listId, minRank, maxRank]);

  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [listId]);
  return {
    rows,
    minRank,
    maxRank,
    selectedListLabel: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : `List #${listId} (Not Found)`
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');
    if (lists.length === 0) {
      return res.render('ranks', {
        lists: [],
        selectedList: '',
        minRank: 1,
        maxRank: 25,
        rows: [],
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
    const parsed = parseRange(req.query.minRank, req.query.maxRank);
    const unknownList = !lists.some((l) => l.ListID === selectedList);

    if (parsed.error) {
      const safeMin = Array.isArray(req.query.minRank) ? req.query.minRank[0] : req.query.minRank;
      const safeMax = Array.isArray(req.query.maxRank) ? req.query.maxRank[0] : req.query.maxRank;
      return res.render('ranks', {
        lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
        selectedList,
        unknownList,
        minRank: safeMin || 1,
        maxRank: safeMax || 25,
        error: parsed.error,
        rows: []
      });
    }

    const data = await queryRanks(pool, { listId: selectedList, ...parsed });
    res.render('ranks', {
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
      return res.status(400).render('partials/ranks_table', { error: 'Invalid List selection.', rows: [] });
    }
    const parsed = parseRange(req.query.minRank, req.query.maxRank);
    if (parsed.error) {
      return res.render('partials/ranks_table', { error: parsed.error, rows: [] });
    }
    const pool = req.app.locals.pool;
    const data = await queryRanks(pool, { listId, ...parsed });
    res.setHeader('HX-Push-Url', `/ranks?listId=${listId}&minRank=${parsed.minRank}&maxRank=${parsed.maxRank}`);
    res.render('partials/ranks_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
