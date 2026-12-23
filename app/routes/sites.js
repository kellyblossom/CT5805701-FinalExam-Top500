const express = require('express');

const router = express.Router();

async function querySites(pool, countryId, keyword) {
  const params = [Number(countryId)];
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
  `, [Number(countryId)]);

  return { rows, countryMeta, keyword: trimmed };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [countries] = await pool.query('SELECT CountryID, CountryName FROM Countries ORDER BY CountryName ASC');
    const defaultCountry = countries.find((c) => c.CountryName === 'United States') || countries[0];
    const selectedCountry = req.query.countryId ? Number(req.query.countryId) : defaultCountry.CountryID;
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
    const pool = req.app.locals.pool;
    const countryId = Number(req.query.countryId);
    if (!Number.isInteger(countryId)) {
      return res.status(400).send('<div class="alert alert-warning">Invalid Country ID.</div>');
    }
    const data = await querySites(pool, countryId, req.query.q || '');
    res.render('partials/sites_table', { ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
