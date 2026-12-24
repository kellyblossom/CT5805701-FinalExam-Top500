const path = require('path');
const express = require('express');
const { engine } = require('express-handlebars');
const { pool, PORT, formatListLabel } = require('./config');

const app = express();

// Hardening: hide Express signature & emit standard defensive HTTP headers
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  res.setHeader('Vary', 'HX-Request, HX-History-Restore-Request');
  next();
});

// Parse form bodies before mounting routes (Express 5 requirement) with bounded payload size
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve frontend libraries locally so the app runs offline without external CDNs
app.use('/vendor/htmx.min.js', express.static(path.join(__dirname, 'node_modules/htmx.org/dist/htmx.min.js')));
app.use('/vendor/bootstrap.min.css', express.static(path.join(__dirname, 'node_modules/bootstrap/dist/css/bootstrap.min.css')));
app.use('/vendor/bootstrap-icons', express.static(path.join(__dirname, 'node_modules/bootstrap-icons/font')));

// Configure Handlebars with defaultLayout: false so HTMX routes return fragments cleanly
app.engine('hbs', engine({
  extname: '.hbs',
  defaultLayout: false,
  partialsDir: path.join(__dirname, 'views', 'partials'),
  helpers: {
    fmtNum: (val) => {
      if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
      return Number(val).toLocaleString('en-US');
    },
    fmtDecimal: (val, digits = 1) => {
      if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
      const d = typeof digits === 'number' ? digits : 1;
      return Number(val).toLocaleString('en-US', {
        minimumFractionDigits: d,
        maximumFractionDigits: d
      });
    },
    fmtInt: (val) => {
      if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
      return Math.round(Number(val)).toLocaleString('en-US');
    },
    eq: (a, b) => String(a) === String(b),
    pct: (part, total) => {
      const p = Number(part);
      const t = Number(total);
      if (!t || Number.isNaN(p) || Number.isNaN(t)) return '0.0';
      return ((p / t) * 100).toFixed(1);
    },
    rankDelta: (curr, prev) => {
      if (prev === null || prev === undefined) return 'NEW';
      const diff = Number(prev) - Number(curr);
      if (diff > 0) return `▲ +${diff}`;
      if (diff < 0) return `▼ ${diff}`;
      return '—';
    },
    rankDeltaClass: (curr, prev) => {
      if (prev === null || prev === undefined) return 'badge-new';
      const diff = Number(prev) - Number(curr);
      if (diff > 0) return 'badge-up';
      if (diff < 0) return 'badge-down';
      return 'badge-flat';
    },
    listLabel: (listId, year, month) => formatListLabel(listId, year, month)
  }
}));
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));

// Attach shared pool to app.locals for routes
app.locals.pool = pool;

// Health check endpoint for Docker Compose & uptime probes
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.status(200).json({ status: 'ok', db: 'connected' });
  } catch (err) {
    return res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

const PARTIAL_REDIRECT_MAP = {
  '/regions/table': '/regions',
  '/continents/table': '/continents',
  '/sites/table': '/sites',
  '/segments/table': '/segments',
  '/ranks/table': '/ranks',
  '/systems/search': '/systems',
  '/systems/compare': '/systems'
};

// Express 5 wildcard middleware: serve full shell on F5/direct load/history restore,
// redirect direct hits on internal partial endpoints to their parent page,
// and serve HTMX fragment when HX-Request is present (and not a history restore).
app.get(/.*/, (req, res, next) => {
  if (
    req.path.startsWith('/public/') ||
    req.path.startsWith('/images/') ||
    req.path.startsWith('/vendor/') ||
    req.path === '/health' ||
    req.path === '/style.css' ||
    req.path === '/client.js' ||
    req.path === '/favicon.ico'
  ) {
    return next();
  }
  const isHtmx = req.get('HX-Request');
  const isHistoryRestore = req.get('HX-History-Restore-Request');
  if (isHtmx && !isHistoryRestore) {
    return next();
  }

  const parentRoute = PARTIAL_REDIRECT_MAP[req.path];
  if (parentRoute) {
    if (req.path === '/systems/compare') {
      return res.redirect(302, parentRoute);
    }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query || {})) {
      if (req.path === '/systems/search' && k === 'offset') continue;
      if (typeof v === 'string' && v !== '') params.set(k, v.slice(0, 120));
      else if (Array.isArray(v) && typeof v[0] === 'string' && v[0] !== '') params.set(k, v[0].slice(0, 120));
    }
    const qs = params.toString();
    return res.redirect(302, qs ? `${parentRoute}?${qs}` : parentRoute);
  }

  const where = req.originalUrl === '/' ? '/overview' : req.originalUrl;
  return res.render('index', { where });
});

// Root & overview fragment dashboard (handles both GET / with HX-Request and GET /overview)
async function renderOverview(req, res, next) {
  try {
    const [[counts]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM Rankings)      AS totalRankings,
        (SELECT COUNT(*) FROM Systems)       AS totalSystems,
        (SELECT COUNT(*) FROM Lists)         AS totalLists,
        (SELECT COUNT(*) FROM Countries)     AS totalCountries,
        (SELECT COUNT(*) FROM Sites)         AS totalSites,
        (SELECT COUNT(*) FROM Regions)       AS totalRegions,
        (SELECT COUNT(*) FROM Continents)    AS totalContinents,
        (SELECT COUNT(*) FROM Manufacturers) AS totalManufacturers,
        (SELECT COUNT(*) FROM Segments)      AS totalSegments
    `);
    const [[latest]] = await pool.query(`
      SELECT ListID, ListYear, ListMonth
      FROM Lists
      ORDER BY ListYear DESC, ListMonth DESC
      LIMIT 1
    `);
    if (!latest) {
      return res.render('overview', {
        counts,
        latestLabel: 'No Lists Loaded',
        latestListId: '',
        top5: []
      });
    }
    const [top5] = await pool.query(`
      SELECT r.RankPos, r.SystemID, r.SiteID, r.ComputerSpec, r.Rmax, r.Rpeak, r.TotalCores,
             c.CountryName, s.SiteName, seg.SegmentName
      FROM Rankings r
      JOIN Sites s      ON s.SiteID      = r.SiteID
      JOIN Countries c  ON c.CountryID   = s.CountryID
      JOIN Segments seg ON seg.SegmentID = r.SegmentID
      WHERE r.ListID = ?
      ORDER BY r.RankPos ASC
      LIMIT 5
    `, [latest.ListID]);

    res.render('overview', {
      counts,
      latestLabel: formatListLabel(latest.ListID, latest.ListYear, latest.ListMonth),
      latestListId: latest.ListID,
      top5
    });
  } catch (err) {
    next(err);
  }
}

app.get('/', renderOverview);
app.get('/overview', renderOverview);

// Feature routers will be mounted below in atomic commits (Req 1–6)
app.use('/systems', require('./routes/systems'));
app.use('/ranks', require('./routes/ranks'));
app.use('/segments', require('./routes/segments'));
app.use('/sites', require('./routes/sites'));
app.use('/continents', require('./routes/continents'));
app.use('/regions', require('./routes/regions'));

// Friendly 404 handler (HTMX 4.0.1 swaps 404 responses by default)
app.use((req, res) => {
  res.status(404).render('not_found', { path: req.originalUrl });
});

// Central error handler
app.use((err, req, res, next) => {
  console.error('[Top500 Error]', err);
  res.status(500).send(
    `<div class="alert alert-danger m-3"><strong>Server Error:</strong> Unable to process request. Please try again.</div>`
  );
});

async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('MySQL pool verified (SELECT 1 OK).');
  } catch (err) {
    console.warn('Warning: initial DB check failed:', err.message);
  }
  const server = app.listen(PORT, () => {
    console.log(`Top 500 Supercomputers app listening on http://localhost:${PORT}`);
  });

  // Graceful shutdown: close HTTP server and MySQL pool cleanly on SIGTERM / SIGINT
  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('Forced exit after shutdown timeout.');
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    server.close(async () => {
      try {
        await pool.end();
        console.log('MySQL connection pool closed.');
      } catch (err) {
        console.error('Error closing MySQL pool:', err.message);
      } finally {
        clearTimeout(forceTimer);
        process.exit(0);
      }
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
