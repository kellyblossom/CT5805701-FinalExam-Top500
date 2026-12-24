const express = require('express');
const { formatListLabel } = require('../config');
const { parsePositiveInt } = require('../utils/validate');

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
  `, [countryId, listId]);

  const [[countryMeta]] = await pool.query('SELECT CountryName FROM Countries WHERE CountryID = ?', [countryId]);
  const [[listMeta]] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists WHERE ListID = ?', [listId]);
  const grandTotalCores = rows.reduce((sum, r) => sum + Number(r.TotalCores), 0);

  return {
    rows: rows.map((row) => ({
      ...row,
      sharePct: grandTotalCores ? ((Number(row.TotalCores) / grandTotalCores) * 100).toFixed(1) : '0.0'
    })),
    grandTotalCores,
    countryName: countryMeta ? countryMeta.CountryName : `Country #${countryId} (Not Found)`,
    listLabelText: listMeta ? formatListLabel(listMeta.ListID, listMeta.ListYear, listMeta.ListMonth) : `List #${listId} (Not Found)`
  };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [countries] = await pool.query('SELECT CountryID, CountryName FROM Countries ORDER BY CountryName ASC');
    const [lists] = await pool.query('SELECT ListID, ListYear, ListMonth FROM Lists ORDER BY ListYear DESC, ListMonth DESC');

    if (countries.length === 0 || lists.length === 0) {
      return res.render('segments', {
        countries,
        lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
        selectedCountry: '',
        selectedList: '',
        sort: 'cores_desc',
        rows: [],
        grandTotalCores: 0,
        countryName: '',
        listLabelText: 'No Data Loaded'
      });
    }

    const defaultCountry = countries.find((c) => c.CountryName === 'United States') || countries[0];
    let selectedCountry = defaultCountry.CountryID;
    let selectedList = lists[0].ListID;
    if (req.query.countryId !== undefined && req.query.countryId !== '') {
      selectedCountry = parsePositiveInt(req.query.countryId);
      if (selectedCountry === null) {
        return res.status(400).send('<div class="alert alert-warning m-3">Invalid Country ID parameter.</div>');
      }
    }
    if (req.query.listId !== undefined && req.query.listId !== '') {
      selectedList = parsePositiveInt(req.query.listId);
      if (selectedList === null) {
        return res.status(400).send('<div class="alert alert-warning m-3">Invalid List ID parameter.</div>');
      }
    }
    const sort = req.query.sort === 'name_asc' ? 'name_asc' : 'cores_desc';

    const data = await querySegments(pool, { countryId: selectedCountry, listId: selectedList, sort });
    const unknownCountry = !countries.some((c) => c.CountryID === selectedCountry);
    const unknownList = !lists.some((l) => l.ListID === selectedList);

    res.render('segments', {
      countries,
      lists: lists.map((l) => ({ ...l, label: formatListLabel(l.ListID, l.ListYear, l.ListMonth) })),
      selectedCountry,
      selectedList,
      unknownCountry,
      unknownList,
      sort,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const countryId = parsePositiveInt(req.query.countryId);
    const listId = parsePositiveInt(req.query.listId);
    if (countryId === null || listId === null) {
      return res.status(400).send('<div class="alert alert-warning">Invalid Country or List selection.</div>');
    }
    const pool = req.app.locals.pool;
    const sort = req.query.sort === 'name_asc' ? 'name_asc' : 'cores_desc';
    const data = await querySegments(pool, { countryId, listId, sort });
    res.setHeader('HX-Push-Url', `/segments?countryId=${countryId}&listId=${listId}&sort=${sort}`);
    res.render('partials/segments_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
