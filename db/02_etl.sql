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

-- Trim leading/trailing whitespace from all textual columns (e.g., trailing spaces in Computer specs)
UPDATE staging_top500
SET Manufacturer = TRIM(Manufacturer),
    Computer     = TRIM(Computer),
    Country      = TRIM(Country),
    Segment      = TRIM(Segment),
    Site         = TRIM(Site),
    Region       = TRIM(Region),
    Continent    = TRIM(Continent);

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

-- 3.8 Load unique Systems with their latest Computer description and earliest YearAppear (1,516 rows)
INSERT INTO Systems (SystemID, LatestComputer, FirstYearAppear)
SELECT latest.SystemID, latest.Computer, first_yr.MinYearAppear
FROM (
  SELECT
    SystemID,
    Computer,
    ROW_NUMBER() OVER (PARTITION BY SystemID ORDER BY ListYear DESC, ListMonth DESC, RankPos ASC) AS rn
  FROM staging_top500
) latest
JOIN (
  SELECT SystemID, MIN(YearAppear) AS MinYearAppear
  FROM staging_top500
  GROUP BY SystemID
) first_yr ON first_yr.SystemID = latest.SystemID
WHERE latest.rn = 1
ORDER BY latest.SystemID;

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
