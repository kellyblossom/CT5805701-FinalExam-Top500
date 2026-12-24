const express = require('express');
const { parsePositiveInt, normalizeSearchQuery, escapeLike } = require('../utils/validate');

const router = express.Router();

async function querySites(pool, countryId, keyword) {
  const params = [countryId];
  let kwSql = '';
  const trimmed = normalizeSearchQuery(keyword);
  if (trimmed) {
    kwSql = "AND s.SiteName LIKE ? ESCAPE '\\\\'";
    params.push(`%${escapeLike(trimmed)}%`);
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

  return { rows, countryMeta, selectedCountry: countryId, keyword: trimmed };
}

router.get('/', async (req, res, next) => {
  try {
    const pool = req.app.locals.pool;
    const [countries] = await pool.query('SELECT CountryID, CountryName FROM Countries ORDER BY CountryName ASC');
    if (countries.length === 0) {
      return res.render('sites', {
        countries: [],
        selectedCountry: '',
        rows: [],
        countryMeta: null,
        keyword: ''
      });
    }
    const defaultCountry = countries.find((c) => c.CountryName === 'United States') || countries[0];
    let selectedCountry = defaultCountry.CountryID;
    if (req.query.countryId !== undefined && req.query.countryId !== '') {
      selectedCountry = parsePositiveInt(req.query.countryId);
      if (selectedCountry === null) {
        return res.status(400).send('<div class="alert alert-warning m-3">Invalid Country ID parameter.</div>');
      }
    }
    const keyword = normalizeSearchQuery(req.query.q);

    const data = await querySites(pool, selectedCountry, keyword);
    const unknownCountry = !countries.some((c) => c.CountryID === selectedCountry);
    res.render('sites', {
      countries,
      selectedCountry,
      unknownCountry,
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
    const qTrim = normalizeSearchQuery(req.query.q);
    const data = await querySites(pool, countryId, qTrim);
    res.setHeader('HX-Push-Url', `/sites?countryId=${countryId}${qTrim ? `&q=${encodeURIComponent(qTrim)}` : ''}`);
    res.render('partials/sites_table', { ...data });
  } catch (err) {
    next(err);
  }
});

// Site Drill-Down: show all unique supercomputers hosted at a given SiteID
router.get('/:id', async (req, res, next) => {
  try {
    const siteId = parsePositiveInt(req.params.id);
    if (siteId === null) {
      return res.status(400).send('<div class="alert alert-warning m-3">Invalid Site ID.</div>');
    }

    const pool = req.app.locals.pool;
    const [[site]] = await pool.query(`
      SELECT s.SiteID, s.SiteName, s.CountryID, c.CountryName, rg.RegionName, ct.ContinentName
      FROM Sites s
      JOIN Countries c   ON c.CountryID   = s.CountryID
      JOIN Regions rg    ON rg.RegionID   = c.RegionID
      JOIN Continents ct ON ct.ContinentID = c.ContinentID
      WHERE s.SiteID = ?
    `, [siteId]);

    if (!site) {
      return res.status(404).render('not_found', { path: req.originalUrl });
    }

    const [systems] = await pool.query(`
      SELECT
        r.SystemID,
        vs.LatestComputer,
        vs.LatestManufacturer,
        vs.FirstYearAppear,
        COUNT(*)       AS SiteAppearances,
        MIN(r.RankPos) AS BestRankAtSite,
        MAX(r.Rmax)    AS PeakRmaxAtSite,
        MAX(r.TotalCores) AS PeakCoresAtSite
      FROM Rankings r
      JOIN v_SystemSummary vs ON vs.SystemID = r.SystemID
      WHERE r.SiteID = ?
      GROUP BY r.SystemID, vs.LatestComputer, vs.LatestManufacturer, vs.FirstYearAppear
      ORDER BY BestRankAtSite ASC, PeakRmaxAtSite DESC
    `, [siteId]);

    const totalEntries = systems.reduce((sum, s) => sum + Number(s.SiteAppearances || 0), 0);
    const bestRank = systems.length ? Math.min(...systems.map((s) => Number(s.BestRankAtSite))) : null;
    const peakRmax = systems.length ? Math.max(...systems.map((s) => Number(s.PeakRmaxAtSite))) : 0;

    res.render('site_detail', {
      site,
      systems,
      uniqueSystems: systems.length,
      totalEntries,
      bestRank,
      peakRmax
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
