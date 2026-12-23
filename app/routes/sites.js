const express = require('express');
const { parsePositiveInt } = require('../utils/validate');

const router = express.Router();

async function querySites(pool, countryId, keyword) {
  const params = [countryId];
  let kwSql = '';
  const trimmed = (keyword || '').trim();
  if (trimmed) {
    kwSql = 'AND s.SiteName LIKE ?';
    params.push(`%${trimmed}%`);
  }

  const [rows] = await pool.query(`
    SELECT
      s.SiteID,
      s.SiteName,
      COUNT(DISTINCT r.SystemID) AS DistinctSystems,
      COUNT(r.ListID) AS TotalEntries,
      MIN(r.RankPos) AS BestRank,
      MAX(r.Rmax) AS PeakRmax
    FROM Sites s
    LEFT JOIN Rankings r ON r.SiteID = s.SiteID
    WHERE s.CountryID = ? ${kwSql}
    GROUP BY s.SiteID, s.SiteName
    ORDER BY s.SiteName ASC
  `, params);

  const [[countryMeta]] = await pool.query(`
    SELECT c.CountryName, rg.RegionName, ct.ContinentName
    FROM Countries c
    JOIN Regions rg ON rg.RegionID = c.RegionID
    JOIN Continents ct ON ct.ContinentID = c.ContinentID
    WHERE c.CountryID = ?
  `, [countryId]);

  return { rows, countryMeta, keyword: trimmed };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [countries] = await pool.query('SELECT CountryID, CountryName FROM Countries ORDER BY CountryName ASC');
    const defaultCountry = countries.find((c) => c.CountryName === 'United States') || countries[0];
    let selectedCountry = defaultCountry.CountryID;
    if (req.query.countryId !== undefined && req.query.countryId !== '') {
      selectedCountry = parsePositiveInt(req.query.countryId);
      if (selectedCountry === null) {
        return res.status(400).send('<div class="alert alert-warning m-3">Invalid Country ID parameter.</div>');
      }
    }
    const keyword = req.query.q || '';

    const data = await querySites(pool, selectedCountry, keyword);
    res.render('sites', {
      countries,
      selectedCountry,
      ...data
    });
  } catch (err) {
    next(err);
  }
});

router.get('/table', async (req, res, next) => {
  try {
    const countryId = parsePositiveInt(req.query.countryId);
    if (countryId === null) {
      return res.status(400).send('<div class="alert alert-warning">Invalid Country ID parameter.</div>');
    }
    const pool = req.app.locals.pool;
    const data = await querySites(pool, countryId, req.query.q || '');
    res.render('partials/sites_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
