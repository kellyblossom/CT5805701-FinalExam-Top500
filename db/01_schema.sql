-- =============================================================================
-- Top 500 Supercomputers (CT5805701 Final Exam) — Physical 3NF Database Schema
-- DBMS: MySQL 8.0 (InnoDB, utf8mb4)
-- =============================================================================

-- Configure client connection to use full 4-byte UTF-8 encoding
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
