# Top 500 Supercomputers — Final Exam (CT5805701)

Take-home practical final exam for **CT5805701 — Software Engineering in Construction Information Systems** (NTUST, Prof. Yo-Ming Hsieh).

## Quick Start (2 Commands)

```bash
git clone https://github.com/kellyblossom/CT5805701-FinalExam-Top500.git
cd CT5805701-FinalExam-Top500
docker compose up
```

Then open `http://localhost:3000` (override host port via `WEB_PORT` if needed).

---

## Project Structure

```text
FinalExam_Top500/
├── README.md          # ER Model (Mermaid), SQL DDL + Commented ETL, Feature & Test Docs
├── compose.yaml       # Zero-config MySQL 8 + Web App orchestration
├── Dockerfile         # Builds app/ into /app as non-root USER node (NODE_ENV=production)
├── .dockerignore      # Keeps Docker build context minimal
├── .gitattributes     # Forces LF line endings on *.tsv and *.sql for Windows clones
├── .gitignore
├── data/
│   └── data.tsv       # Raw Top 500 Supercomputers dataset (since 2018)
├── db/
│   ├── 01_schema.sql  # 3NF physical schema DDL + CHECK constraints + v_SystemSummary VIEW
│   └── 02_etl.sql     # Commented SQL ETL (Extract -> Transform -> Load)
└── app/               # Three-tier web app (Express 5 + Handlebars + HTMX 4.0.1)
    ├── routes/        # 6 feature routers (regions, continents, sites, segments, ranks, systems)
    ├── utils/         # Zero-dependency format & defensive validation/LIKE-escaping helpers
    ├── views/         # Handlebars pages & HTMX partials (incl. site_detail.hbs)
    ├── public/        # style.css, external CSP-safe client.js, hero SVG
    └── test/          # 36 automated unit & E2E tests (node:test)
```

---

## Task 2 — Physical Database Design & 3NF ER Model (Mermaid)

The raw dataset `data/data.tsv` contains **9,000 rows × 17 columns** covering **18 semi-annual Top 500 lists** (`List 60` = 2018-06 through `List 43` = 2026-11; 500 ranked supercomputers per list). It is heavily denormalized and contains 4 real-world data quality issues discovered during profiling:

1. **Inconsistent `Segment` encoding (Lists 57–60, 2018–2019):** Numeric codes were used instead of labels (`1` → `Academic`, `3` → `Government`, `4` → `Industry`, `5` → `Others`, `6` → `Research`, `7` → `Vendor`).
2. **Duplicate `Country` names:** `Korea, South` / `South Korea` and `Czech Republic` / `Czechia` (51 raw → **49 canonical countries**). Once normalized, `SiteID → Country` becomes a 100% strict functional dependency (0 violations).
3. **Inconsistent `Region` label (Taiwan):** `Eastern and South-Eastern Asia` missing the `(UN SDG)` suffix (8 raw → **7 canonical UN SDG regions**).
4. **Historical entity drift & collation:** 18 `SiteID`s changed names over time, `Dell EMC`/`DELL EMC` merged under `utf8mb4_unicode_ci` (**80 canonical manufacturers**), and some `SystemID`s upgraded `Computer`, `Manufacturer`, `Segment`, `Rmax`, `Rpeak`, `TotalCores`, or relocated `SiteID`. Therefore:
   - `Sites` keeps the latest `SiteName` per `SiteID`.
   - `Systems` is a **pure identity table (`SystemID PK`)** with **zero derived/redundant columns** (eliminating any update anomaly against `Rankings`).
   - `Rankings` (PK: `(ListID, SystemID)`) stores exact per-list snapshot facts and foreign keys so **zero historical accuracy is lost**.
   - **SQL View `v_SystemSummary`** dynamically derives `LatestComputer`, `FirstYearAppear`, `BestRank`, `PeakRmax`, `PeakRpeak`, and `PeakCores` from `Rankings`.
5. **Known upstream raw-data anomaly (`SystemID 179801` — `Sugon TC6000`):** Two rows in Lists 56–57 contain `Rmax = 1,661,000.00 > Rpeak = 181,300.00` (916.2%) in the official source `data/data.tsv`. To preserve source fidelity without fabricating metrics, values are loaded verbatim and flagged with an explicit footnote (`*`) on the System Detail and Comparison views.

### Normalization Compliance (1NF, 2NF, 3NF — No Direct M:N)

- **1NF:** Every column holds an atomic scalar value; every table has an explicit Primary Key (`PK`).
- **2NF:** All composite-key non-key attributes (in `Rankings`, PK `(ListID, SystemID)`) depend on the **entire** composite key. List metadata (`ListYear`, `ListMonth`) lives in `Lists`.
- **3NF:** All transitive dependencies are eliminated into lookup tables (`Continents`, `Regions`, `Countries`, `Sites`, `Manufacturers`, `Segments`), and derived system summaries are computed via SQL View `v_SystemSummary` instead of duplicated in `Systems`. Note that `RegionID` and `ContinentID` are independent direct attributes of `Countries` because UN SDG regions span multiple continents (`Region ↛ Continent`).
- **No direct M:N:** Every relationship is strictly **1:N** (the M:N relationship between `Lists` and `Systems` is resolved via `Rankings`).

### Physical ER Diagram (Mermaid)

```mermaid
erDiagram
    direction TB
    Continents ||--o{ Countries : "classifies"
    Regions ||--o{ Countries : "groups UN SDG"
    Countries ||--o{ Sites : "contains"
    Sites ||--o{ Rankings : "hosts"
    Lists ||--o{ Rankings : "publishes"
    Systems ||--o{ Rankings : "appears in"
    Manufacturers ||--o{ Rankings : "builds"
    Segments ||--o{ Rankings : "categorizes"

    Continents {
        INT ContinentID PK "AUTO_INCREMENT"
        VARCHAR ContinentName UK "VARCHAR(50), NOT NULL, 6 rows"
    }

    Regions {
        INT RegionID PK "AUTO_INCREMENT"
        VARCHAR RegionName UK "VARCHAR(100), NOT NULL, 7 rows"
    }

    Countries {
        INT CountryID PK "AUTO_INCREMENT"
        VARCHAR CountryName UK "VARCHAR(60), NOT NULL, 49 rows"
        INT RegionID FK "NOT NULL"
        INT ContinentID FK "NOT NULL"
    }

    Sites {
        INT SiteID PK "Natural ID, 522 rows"
        VARCHAR SiteName "VARCHAR(150), NOT NULL, latest"
        INT CountryID FK "NOT NULL"
    }

    Lists {
        INT ListID PK "Natural ID, 18 rows"
        SMALLINT ListYear "NOT NULL, UK(Year,Month)"
        TINYINT ListMonth "NOT NULL, UK(Year,Month)"
    }

    Manufacturers {
        INT ManufacturerID PK "AUTO_INCREMENT"
        VARCHAR ManufacturerName UK "VARCHAR(100), NOT NULL, 80 rows"
    }

    Segments {
        INT SegmentID PK "AUTO_INCREMENT"
        VARCHAR SegmentName UK "VARCHAR(30), NOT NULL, 6 rows"
    }

    Systems {
        INT SystemID PK "Pure identity, 1516 rows"
    }

    Rankings {
        INT ListID PK, FK "NOT NULL, 9000 rows"
        INT SystemID PK, FK "NOT NULL"
        SMALLINT RankPos "NOT NULL, UK(ListID,RankPos)"
        DECIMAL Rmax "DECIMAL(18,2), raw TFlop/s col"
        DECIMAL Rpeak "DECIMAL(18,2), raw TFlop/s col"
        INT TotalCores "NOT NULL"
        SMALLINT YearAppear "NOT NULL"
        VARCHAR ComputerSpec "VARCHAR(255), NOT NULL"
        INT ManufacturerID FK "NOT NULL"
        INT SegmentID FK "NOT NULL"
        INT SiteID FK "NOT NULL"
    }
```

---

## Task 3 — SQL DDL & ETL Pipeline (with Comments)

The full commented SQL scripts live in [`db/01_schema.sql`](db/01_schema.sql) and [`db/02_etl.sql`](db/02_etl.sql) (automatically executed in order by Docker MySQL on first startup) and are reproduced verbatim below.

### 3.1 Physical Schema DDL & View (`db/01_schema.sql`)

```sql
-- =============================================================================
-- Top 500 Supercomputers (CT5805701 Final Exam) — Physical 3NF Database Schema
-- DBMS: MySQL 8.0 (InnoDB, utf8mb4)
-- =============================================================================

SET NAMES utf8mb4;

-- Create the application database with full Unicode support (handles non-ASCII site/system names)
CREATE DATABASE IF NOT EXISTS top500
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Switch to the top500 database before creating tables
USE top500;

-- 1. Lookup table of continents (6 distinct rows)
CREATE TABLE IF NOT EXISTS Continents (
  ContinentID   INT          NOT NULL AUTO_INCREMENT,
  ContinentName VARCHAR(50)  NOT NULL,
  PRIMARY KEY (ContinentID),
  UNIQUE KEY uq_continent_name (ContinentName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Lookup table of UN SDG geographic regions (7 canonical rows after cleaning Taiwan suffix)
CREATE TABLE IF NOT EXISTS Regions (
  RegionID   INT          NOT NULL AUTO_INCREMENT,
  RegionName VARCHAR(100) NOT NULL,
  PRIMARY KEY (RegionID),
  UNIQUE KEY uq_region_name (RegionName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Countries reference table (49 canonical rows)
--    RegionID and ContinentID are stored directly because UN SDG regions span multiple continents
CREATE TABLE IF NOT EXISTS Countries (
  CountryID   INT         NOT NULL AUTO_INCREMENT,
  CountryName VARCHAR(60) NOT NULL,
  RegionID    INT         NOT NULL,
  ContinentID INT         NOT NULL,
  PRIMARY KEY (CountryID),
  UNIQUE KEY uq_country_name (CountryName),
  KEY idx_countries_region (RegionID),
  KEY idx_countries_continent (ContinentID),
  CONSTRAINT fk_countries_region
    FOREIGN KEY (RegionID) REFERENCES Regions (RegionID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_countries_continent
    FOREIGN KEY (ContinentID) REFERENCES Continents (ContinentID)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Sites table (522 distinct SiteIDs; each SiteID maps strictly to one canonical CountryID)
CREATE TABLE IF NOT EXISTS Sites (
  SiteID    INT          NOT NULL,
  SiteName  VARCHAR(150) NOT NULL,
  CountryID INT          NOT NULL,
  PRIMARY KEY (SiteID),
  KEY idx_sites_country (CountryID),
  CONSTRAINT fk_sites_country
    FOREIGN KEY (CountryID) REFERENCES Countries (CountryID)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Top 500 semi-annual publication Lists (18 rows: List 60 in 2018-06 to List 43 in 2026-11)
CREATE TABLE IF NOT EXISTS Lists (
  ListID    INT      NOT NULL,
  ListYear  SMALLINT NOT NULL,
  ListMonth TINYINT  NOT NULL,
  PRIMARY KEY (ListID),
  UNIQUE KEY uq_list_year_month (ListYear, ListMonth),
  CONSTRAINT chk_lists_year  CHECK (ListYear >= 1993),
  CONSTRAINT chk_lists_month CHECK (ListMonth IN (6, 11))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Lookup table of system Manufacturers (80 canonical names; 'Dell EMC'/'DELL EMC' unified by utf8mb4_unicode_ci)
CREATE TABLE IF NOT EXISTS Manufacturers (
  ManufacturerID   INT          NOT NULL AUTO_INCREMENT,
  ManufacturerName VARCHAR(100) NOT NULL,
  PRIMARY KEY (ManufacturerID),
  UNIQUE KEY uq_manufacturer_name (ManufacturerName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Lookup table of market Segments (6 canonical names after mapping legacy numeric codes)
CREATE TABLE IF NOT EXISTS Segments (
  SegmentID   INT         NOT NULL AUTO_INCREMENT,
  SegmentName VARCHAR(30) NOT NULL,
  PRIMARY KEY (SegmentID),
  UNIQUE KEY uq_segment_name (SegmentName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Supercomputer system identity table (1,516 unique SystemIDs)
--    Pure identity entity with zero derived attributes (eliminates update anomalies with Rankings)
CREATE TABLE IF NOT EXISTS Systems (
  SystemID INT NOT NULL,
  PRIMARY KEY (SystemID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Associative fact table resolving the M:N relationship between Lists and Systems (9,000 rows)
--    Stores per-list snapshots so upgrades (Rmax/Rpeak/Cores/Segment/Manufacturer/Site) are preserved
CREATE TABLE IF NOT EXISTS Rankings (
  ListID         INT           NOT NULL,
  SystemID       INT           NOT NULL,
  RankPos        SMALLINT      NOT NULL,
  Rmax           DECIMAL(18,2) NOT NULL,
  Rpeak          DECIMAL(18,2) NOT NULL,
  TotalCores     INT           NOT NULL,
  YearAppear     SMALLINT      NOT NULL,
  ComputerSpec   VARCHAR(255)  NOT NULL,
  ManufacturerID INT           NOT NULL,
  SegmentID      INT           NOT NULL,
  SiteID         INT           NOT NULL,
  PRIMARY KEY (ListID, SystemID),
  UNIQUE KEY uq_rankings_list_rank (ListID, RankPos),
  KEY idx_rankings_system (SystemID),
  KEY idx_rankings_site (SiteID),
  KEY idx_rankings_segment (SegmentID),
  KEY idx_rankings_manufacturer (ManufacturerID),
  CONSTRAINT fk_rankings_list
    FOREIGN KEY (ListID) REFERENCES Lists (ListID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rankings_system
    FOREIGN KEY (SystemID) REFERENCES Systems (SystemID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rankings_manufacturer
    FOREIGN KEY (ManufacturerID) REFERENCES Manufacturers (ManufacturerID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rankings_segment
    FOREIGN KEY (SegmentID) REFERENCES Segments (SegmentID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rankings_site
    FOREIGN KEY (SiteID) REFERENCES Sites (SiteID)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_rankings_rank  CHECK (RankPos BETWEEN 1 AND 500),
  CONSTRAINT chk_rankings_rmax  CHECK (Rmax >= 0),
  CONSTRAINT chk_rankings_rpeak CHECK (Rpeak >= 0),
  CONSTRAINT chk_rankings_cores CHECK (TotalCores > 0),
  CONSTRAINT chk_rankings_year  CHECK (YearAppear >= 1993)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. SQL View deriving latest snapshot & lifetime aggregates per System (zero redundant storage!)
CREATE OR REPLACE VIEW v_SystemSummary AS
WITH ranked_snapshots AS (
  SELECT
    r.SystemID,
    r.ComputerSpec,
    r.YearAppear,
    r.RankPos,
    r.Rmax,
    r.Rpeak,
    r.TotalCores,
    m.ManufacturerName,
    seg.SegmentName,
    s.SiteName,
    c.CountryName,
    ROW_NUMBER() OVER (
      PARTITION BY r.SystemID
      ORDER BY l.ListYear DESC, l.ListMonth DESC, r.RankPos ASC
    ) AS rn
  FROM Rankings r
  JOIN Lists l         ON l.ListID         = r.ListID
  JOIN Manufacturers m ON m.ManufacturerID = r.ManufacturerID
  JOIN Segments seg    ON seg.SegmentID    = r.SegmentID
  JOIN Sites s         ON s.SiteID         = r.SiteID
  JOIN Countries c     ON c.CountryID      = s.CountryID
),
agg AS (
  SELECT
    SystemID,
    MIN(YearAppear) AS FirstYearAppear,
    COUNT(*)        AS Appearances,
    MIN(RankPos)    AS BestRank,
    MAX(RankPos)    AS WorstRank,
    MAX(Rmax)       AS PeakRmax,
    MAX(Rpeak)      AS PeakRpeak,
    MAX(TotalCores) AS PeakCores
  FROM Rankings
  GROUP BY SystemID
)
SELECT
  a.SystemID,
  rs.ComputerSpec     AS LatestComputer,
  a.FirstYearAppear,
  a.Appearances,
  a.BestRank,
  a.WorstRank,
  a.PeakRmax,
  a.PeakRpeak,
  a.PeakCores,
  rs.ManufacturerName AS LatestManufacturer,
  rs.SegmentName      AS LatestSegment,
  rs.SiteName         AS LatestSite,
  rs.CountryName      AS LatestCountry
FROM agg a
JOIN ranked_snapshots rs
  ON rs.SystemID = a.SystemID AND rs.rn = 1;
```

### 3.2 Commented ETL Pipeline (`db/02_etl.sql`)

```sql
-- =============================================================================
-- Top 500 Supercomputers (CT5805701 Final Exam) — SQL ETL Pipeline
-- Phases: EXTRACT (TSV -> staging) -> TRANSFORM (clean/normalize) -> LOAD (3NF)
-- =============================================================================

SET NAMES utf8mb4;
USE top500;

-- -----------------------------------------------------------------------------
-- PHASE 1: EXTRACT — Create staging table and load raw data/data.tsv
-- -----------------------------------------------------------------------------

-- Drop any leftover staging table so the ETL script can be safely re-run on an empty schema
DROP TABLE IF EXISTS staging_top500;

-- Staging table mirroring the exact 17 columns of data/data.tsv
CREATE TABLE staging_top500 (
  ListID       INT           NOT NULL,
  ListYear     SMALLINT      NOT NULL,
  ListMonth    TINYINT       NOT NULL,
  RankPos      SMALLINT      NOT NULL,
  SystemID     INT           NOT NULL,
  Manufacturer VARCHAR(100)  NOT NULL,
  Computer     VARCHAR(255)  NOT NULL,
  Rmax         DECIMAL(18,2) NOT NULL,
  Rpeak        DECIMAL(18,2) NOT NULL,
  Country      VARCHAR(60)   NOT NULL,
  YearAppear   SMALLINT      NOT NULL,
  TotalCores   INT           NOT NULL,
  Segment      VARCHAR(30)   NOT NULL,
  SiteID       INT           NOT NULL,
  Site         VARCHAR(150)  NOT NULL,
  Region       VARCHAR(100)  NOT NULL,
  Continent    VARCHAR(50)   NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bulk load the tab-separated file mounted at /var/lib/mysql-files/data.tsv
-- ESCAPED BY '' preserves literal quotes/characters; IGNORE 1 LINES skips the header row
LOAD DATA INFILE '/var/lib/mysql-files/data.tsv'
INTO TABLE staging_top500
CHARACTER SET utf8mb4
FIELDS TERMINATED BY '\t'
ESCAPED BY ''
LINES TERMINATED BY '\n'
IGNORE 1 LINES
(ListID, ListYear, ListMonth, RankPos, SystemID, Manufacturer, Computer,
 Rmax, Rpeak, Country, YearAppear, TotalCores, Segment, SiteID, Site, Region, Continent);

-- -----------------------------------------------------------------------------
-- PHASE 2: TRANSFORM — Clean whitespace and standardize inconsistent labels
-- -----------------------------------------------------------------------------

-- Trim leading/trailing whitespace (and strip any trailing CR for Windows CRLF safety)
UPDATE staging_top500
SET Manufacturer = TRIM(Manufacturer),
    Computer     = TRIM(Computer),
    Country      = TRIM(Country),
    Segment      = TRIM(Segment),
    Site         = TRIM(Site),
    Region       = TRIM(Region),
    Continent    = TRIM(TRIM(TRAILING '\r' FROM Continent));

-- Map legacy numeric Segment codes from Lists 57-60 (2018-2019) to canonical text labels
-- Verified via SystemID continuity across 2019-11 -> 2020-06 lists
UPDATE staging_top500
SET Segment = CASE Segment
  WHEN '1' THEN 'Academic'
  WHEN '3' THEN 'Government'
  WHEN '4' THEN 'Industry'
  WHEN '5' THEN 'Others'
  WHEN '6' THEN 'Research'
  WHEN '7' THEN 'Vendor'
  ELSE Segment
END
WHERE Segment IN ('1', '3', '4', '5', '6', '7');

-- Unify alternate country names so SiteID -> Country is a strict functional dependency (0 violations)
UPDATE staging_top500
SET Country = CASE Country
  WHEN 'Korea, South'   THEN 'South Korea'
  WHEN 'Czech Republic' THEN 'Czechia'
  ELSE Country
END
WHERE Country IN ('Korea, South', 'Czech Republic');

-- Standardize Taiwan's region string to match the canonical UN SDG suffix
UPDATE staging_top500
SET Region = 'Eastern and South-Eastern Asia (UN SDG)'
WHERE Region = 'Eastern and South-Eastern Asia';

-- -----------------------------------------------------------------------------
-- PHASE 3: LOAD — Populate 3NF tables (parent/lookup tables first, child last)
-- -----------------------------------------------------------------------------

-- 3.1 Load unique Continents (6 rows)
INSERT INTO Continents (ContinentName)
SELECT DISTINCT Continent
FROM staging_top500
ORDER BY Continent;

-- 3.2 Load unique canonical UN SDG Regions (7 rows)
INSERT INTO Regions (RegionName)
SELECT DISTINCT Region
FROM staging_top500
ORDER BY Region;

-- 3.3 Load unique Countries linked to their RegionID and ContinentID (49 rows)
INSERT INTO Countries (CountryName, RegionID, ContinentID)
SELECT DISTINCT
  s.Country,
  r.RegionID,
  ct.ContinentID
FROM staging_top500 s
JOIN Regions r     ON r.RegionName     = s.Region
JOIN Continents ct ON ct.ContinentName = s.Continent
ORDER BY s.Country;

-- 3.4 Load Sites using each SiteID's most recent Site name (522 rows; handles 18 renamed sites)
INSERT INTO Sites (SiteID, SiteName, CountryID)
SELECT ranked.SiteID, ranked.Site, c.CountryID
FROM (
  SELECT
    SiteID,
    Site,
    Country,
    ROW_NUMBER() OVER (PARTITION BY SiteID ORDER BY ListYear DESC, ListMonth DESC, RankPos ASC) AS rn
  FROM staging_top500
) ranked
JOIN Countries c ON c.CountryName = ranked.Country
WHERE ranked.rn = 1
ORDER BY ranked.SiteID;

-- 3.5 Load unique Top 500 publication Lists (18 rows)
INSERT INTO Lists (ListID, ListYear, ListMonth)
SELECT DISTINCT ListID, ListYear, ListMonth
FROM staging_top500
ORDER BY ListID;

-- 3.6 Load unique Manufacturers (80 canonical rows under utf8mb4_unicode_ci)
INSERT INTO Manufacturers (ManufacturerName)
SELECT DISTINCT Manufacturer
FROM staging_top500
ORDER BY Manufacturer;

-- 3.7 Load unique canonical Segments (6 rows)
INSERT INTO Segments (SegmentName)
SELECT DISTINCT Segment
FROM staging_top500
ORDER BY Segment;

-- 3.8 Load unique Systems as pure identity rows (1,516 rows; derived summaries come from v_SystemSummary VIEW)
INSERT INTO Systems (SystemID)
SELECT DISTINCT SystemID
FROM staging_top500
ORDER BY SystemID;

-- 3.9 Load all 9,000 per-list ranking facts into Rankings by resolving all lookup foreign keys
INSERT INTO Rankings (
  ListID, SystemID, RankPos, Rmax, Rpeak, TotalCores,
  YearAppear, ComputerSpec, ManufacturerID, SegmentID, SiteID
)
SELECT
  s.ListID,
  s.SystemID,
  s.RankPos,
  s.Rmax,
  s.Rpeak,
  s.TotalCores,
  s.YearAppear,
  s.Computer,
  m.ManufacturerID,
  seg.SegmentID,
  s.SiteID
FROM staging_top500 s
JOIN Manufacturers m ON m.ManufacturerName = s.Manufacturer
JOIN Segments seg    ON seg.SegmentName    = s.Segment
ORDER BY s.ListID, s.RankPos;

-- -----------------------------------------------------------------------------
-- PHASE 4: CLEANUP — Remove temporary staging table so only 3NF tables remain
-- -----------------------------------------------------------------------------

DROP TABLE staging_top500;
```

### 3.3 ETL Verification Queries

```sql
-- Confirm exactly 9 base tables + 1 derived SQL View (staging_top500 dropped)
SHOW FULL TABLES;

-- Verify row counts across all 3NF tables and the derived view
SELECT 'Continents'      AS ObjectName, COUNT(*) AS RowCount FROM Continents
UNION ALL SELECT 'Regions',         COUNT(*) FROM Regions
UNION ALL SELECT 'Countries',       COUNT(*) FROM Countries
UNION ALL SELECT 'Sites',           COUNT(*) FROM Sites
UNION ALL SELECT 'Lists',           COUNT(*) FROM Lists
UNION ALL SELECT 'Manufacturers',   COUNT(*) FROM Manufacturers
UNION ALL SELECT 'Segments',        COUNT(*) FROM Segments
UNION ALL SELECT 'Systems',         COUNT(*) FROM Systems
UNION ALL SELECT 'Rankings',        COUNT(*) FROM Rankings
UNION ALL SELECT 'v_SystemSummary', COUNT(*) FROM v_SystemSummary;

-- Confirm zero unnormalized legacy country/region/segment values remain
SELECT COUNT(*) AS LegacyCountries FROM Countries WHERE CountryName IN ('Korea, South', 'Czech Republic');
SELECT COUNT(*) AS LegacyRegions   FROM Regions   WHERE RegionName = 'Eastern and South-Eastern Asia';
SELECT GROUP_CONCAT(SegmentName ORDER BY SegmentName) AS CanonicalSegments FROM Segments;
```

---

## Task 4 — Web Application Features (Express 5 + Handlebars + HTMX 4.0.1)

1. Ordered sum of **Rpeak** by **Regions** and **Lists**.
2. Select a **List** → count of supercomputers per **Continent** (descending).
3. Select a **Country** → list of **Sites** in that country, with clickable site drill-down (`/sites/:id`) listing every supercomputer hosted at that site (linked from Overview, Req 3, Req 5, and System Detail).
4. Select a **Country** and **List** → ordered list of **Segments** and total **Cores** per segment.
5. Select a **List** and search supercomputers with **Rank** in a range (`min` – `max`).
6. **Creative Feature — System Explorer, Multi-List History & Side-by-Side Comparison (`/systems`):** Active search across all 1,516 unique supercomputers with **HTMX infinite scroll** (`hx-trigger="revealed"`), full historical progression (Rank delta, Rmax/Rpeak/Cores upgrades, Efficiency `Rmax/Rpeak %`, Site/Segment/Vendor changes across 2018–2026), and side-by-side comparison of **any two of the 1,516 machines** (compact top-150 `<datalist>` autocomplete, manual ID entry, or one-click `+A`/`+B` buttons on every row).

---

## Task 5 — Deployment with Docker Compose

- `.dockerignore` excludes `.git`, `node_modules`, `.env`, `app/test`, and local assets from the build context.
- `Dockerfile` places the web application under `/app`, installs production dependencies cleanly via `npm ci --omit=dev`, and runs Node.js as the least-privilege non-root `USER node`.
- `compose.yaml` configures MySQL 8 (`healthcheck` + automatic schema/view/ETL initialization) and the Node.js web service (`depends_on: condition: service_healthy` + `healthcheck` probing `GET /health`).
- Express enforces strict HTTP security headers including `Content-Security-Policy` (`script-src 'self'`, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, hidden `X-Powered-By`, and graceful shutdown (`SIGTERM`/`SIGINT` closing the server and `pool.end()`).
- Frontend assets (`htmx.org@4.0.1`, `bootstrap@5.3.3`, `bootstrap-icons@1.11.3`) are served locally under `/vendor/` so the app runs reliably even offline.
- Uses default environment fallbacks so `git clone` followed by `docker compose up` starts cleanly without manual `.env` setup.

### Production `.env` Override

Default database credentials are provided only so reviewers can boot the stack in 2 commands. For any shared or production deployment, create a local `.env` file (ignored by `.gitignore`) overriding:

```env
MYSQL_ROOT_PASSWORD=<strong-root-password>
MYSQL_DATABASE=top500
MYSQL_USER=<app-user>
MYSQL_PASSWORD=<strong-app-password>
WEB_PORT=3000
```

### Stopping & Cleaning Up

```bash
# Stop and remove containers & network, keeping the MySQL volume (data persists)
docker compose down

# Stop containers AND delete the MySQL volume so schema & ETL re-run from scratch on next up
docker compose down -v
```

### Testing & Verification

To verify all requirements, edge cases, and security checks with the Docker Compose stack running on `http://localhost:3000`:

```bash
cd app
npm test
```

Runs **36 automated test cases** using Node’s built-in `node:test` runner (`app/test/unit.test.js` + `app/test/smoke.test.js`) with **zero external npm dependencies** so tests run immediately after `git clone && docker compose up`:

| Category | Test IDs | Coverage | Latest Result |
| :--- | :--- | :--- | :---: |
| Unit Tests (Zero-Dep Helpers) | `UT-01` – `UT-07` | `parsePositiveInt`, `parseNonNegativeInt`, `normalizeSearchQuery` (HPP arrays & length cap), `escapeLike` (`\`, `%`, `_`) & `formatListLabel` | **7 / 7 PASS** |
| Infrastructure, CSP & Offline Assets | `TC-01` – `TC-03` | `GET /health` DB ping, security headers (`CSP`, `Vary`, `nosniff`, `DENY`, hidden `X-Powered-By`), local `/vendor/` + `/client.js` CSS/JS/WOFF2 & hero SVG | **3 / 3 PASS** |
| HTMX 4.0.1 Shell, History & 404 | `TC-04` – `TC-06` | `:inherited` attributes, deep-link escaped `hx-get`, `HX-History-Restore-Request`, friendly `404` on unknown routes & methods | **3 / 3 PASS** |
| Req 1 — Regions & `Rpeak` | `TC-07` – `TC-09` | Exact TSV ground-truth sum (`7,065,209,256.0` incl. Taiwan), strict `rpeak_desc` order, nonexistent ID empty state | **3 / 3 PASS** |
| Req 2 — Continents Descending | `TC-10` | Exact total `500` systems & strict DESC ordering on both List #43 (2026-11) and List #60 (2018-06) | **1 / 1 PASS** |
| Req 3 — Sites by Country | `TC-11` – `TC-12` | Unified `South Korea` (21) & `Czechia` (2), keyword filter, empty state, escaped `%` & `_` wildcard safety | **2 / 2 PASS** |
| Req 4 — Segments & Total Cores | `TC-13` – `TC-14` | Exact US List #60 `Research` cores (`11,425,276`, legacy code `'6'`), zero numeric segment leaks, `cores_desc` & `name_asc` sort | **2 / 2 PASS** |
| Req 5 — Rank Range Boundaries | `TC-15` – `TC-16` | Exact counts for `1..1`, `500..500`, `1..500`, `401..500`; invalid boundaries (`0`, `501`, `min>max`, `1.5`, `abc`) | **2 / 2 PASS** |
| Req 6 — Systems & Comparison | `TC-17` – `TC-18` | Search by ID & Manufacturer, detail timeline, side-by-side compare, same-system compare, missing system `404` | **2 / 2 PASS** |
| Security & Defensive Input | `TC-19` – `TC-20` | 15 malformed `NaN`/SQLi/negative/float IDs → HTTP `400` (never `500`), XSS HTML-escaping & SQLi search safety | **2 / 2 PASS** |
| UX Sync, Drill-Down, Scroll & A11y | `TC-21` – `TC-25` | Canonical `HX-Push-Url`, `/sites/:id` drill-down, HTMX infinite scroll (`revealed`), unlimited compare + same-system alert, `<label for>` A11y & zero inline `<script>` | **5 / 5 PASS** |
| Edge-Case & Regression Tests | `TC-26` – `TC-29` | `HX GET /` 200 & `302` redirects on direct partial hits, HPP (`?q=a&q=b`) & 5,000-char safety, escaped LIKE + compact `/systems` (`<70KB`), branded 404 & anomaly footnote | **4 / 4 PASS** |

**Total:** **36 / 36 PASS** (`0` fail, `0` server log errors/warnings).
