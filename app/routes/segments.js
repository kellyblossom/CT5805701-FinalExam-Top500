const express = require('express');
const { formatListLabel } = require('../config');

const router = express.Router();

async function querySegments(pool, { countryId, listId, sort }) {
  const orderSql = sort === 'name_asc'
    ? 'ORDER BY seg.SegmentName ASC'
    : 'ORDER BY TotalCores DESC, seg.SegmentName ASC';

  const [rows] = await pool.query(`
    SELECT
      seg.SegmentName,
      COUNT(*) AS SystemCount,
      SUM(r.TotalCores) AS TotalCores,
      SUM(r.Rpeak) AS TotalRpeak,
      SUM(r.Rmax) AS TotalRmax
    FROM Rankings r
    JOIN Sites s      ON s.SiteID      = r.SiteID
    JOIN Countries c  ON c.CountryID   = s.CountryID
    JOIN Segments seg ON seg.SegmentID = r.SegmentID
    WHERE c.CountryID = ? AND r.ListID = ?
    GROUP BY seg.SegmentID, seg.SegmentName
    ${orderSql}
  `, [Number(countryId), Number(listId)]);

  const [[countryMeta]] = await pool.query('SELECT CountryName FROM Countries WHERE CountryID = ?', [Number(countryId)]);
  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [Number(listId)]);
  const grandTotalCores = rows.reduce((sum, r) => sum + Number(r.TotalCores), 0);

  return {
    rows: rows.map((row) => ({
      ...row,
      sharePct: grandTotalCores ? ((Number(row.TotalCores) / grandTotalCores) * 100).toFixed(1) : '0.0'
    })),
    grandTotalCores,
    countryName: countryMeta ? countryMeta.CountryName : '',
    listLabelText: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : ''
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [countries] = await pool.query('SELECT CountryID, CountryName FROM Countries ORDER BY CountryName ASC');
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');

    const defaultCountry = countries.find((c) => c.CountryName === 'United States') || countries[0];
    const selectedCountry = req.query.countryId ? Number(req.query.countryId) : defaultCountry.CountryID;
    const selectedList = req.query.listId ? Number(req.query.listId) : lists[0].ListID;
    const sort = req.query.sort === 'name_asc' ? 'name_asc' : 'cores_desc';

    const data = await querySegments(pool, { countryId: selectedCountry, listId: selectedList, sort });

    res.render('segments', {
      countries,
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      selectedCountry,
      selectedList,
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
    const countryId = Number(req.query.countryId);
    const listId = Number(req.query.listId);
    if (!Number.isInteger(countryId) || !Number.isInteger(listId)) {
      return res.status(400).send('<div class="alert alert-warning">Invalid Country or List selection.</div>');
    }
    const sort = req.query.sort === 'name_asc' ? 'name_asc' : 'cores_desc';
    const data = await querySegments(pool, { countryId, listId, sort });
    res.render('partials/segments_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
