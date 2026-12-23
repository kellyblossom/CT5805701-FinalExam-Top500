# Top 500 Supercomputers — Final Exam (CT5805701)

Take-home practical final exam for **CT5805701 — Software Engineering in Construction Information Systems** (NTUST, Prof. Yo-Ming Hsieh).

## Quick Start (2 Commands)

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd FinalExam_Top500
docker compose up
```

Then open `http://localhost:3000` (port to be confirmed when `compose.yaml` is added in Task 5).

---

## Project Structure

```text
FinalExam_Top500/
├── README.md          # ER Model (Mermaid), SQL DDL + Commented ETL, Feature Docs
├── compose.yaml       # Zero-config MySQL 8 + Web App orchestration
├── Dockerfile         # Builds app/ into /app inside container
├── .gitignore
├── data/
│   └── data.tsv       # Raw Top 500 Supercomputers dataset (since 2018)
├── db/
│   ├── 01_schema.sql  # 3NF physical schema DDL
│   └── 02_etl.sql     # Commented SQL ETL (Extract -> Transform -> Load)
└── app/               # Three-tier web app (Express 5 + Handlebars + HTMX 4.0.1)
    ├── routes/
    ├── views/
    └── public/
```

---

## Task 2 — Physical Database Design & 3NF ER Model (Mermaid)

The raw dataset `data/data.tsv` contains **9,000 rows × 17 columns** covering **18 semi-annual Top 500 lists** (`List 60` = 2018-06 through `List 43` = 2026-11; 500 ranked supercomputers per list). It is heavily denormalized and contains 4 real-world data quality issues discovered during profiling:

1. **Inconsistent `Segment` encoding (Lists 57–60, 2018–2019):** Numeric codes were used instead of labels (`1` → `Academic`, `3` → `Government`, `4` → `Industry`, `5` → `Others`, `6` → `Research`, `7` → `Vendor`).
2. **Duplicate `Country` names:** `Korea, South` / `South Korea` and `Czech Republic` / `Czechia` (51 raw → **49 canonical countries**). Once normalized, `SiteID → Country` becomes a 100% strict functional dependency (0 violations).
3. **Inconsistent `Region` label (Taiwan):** `Eastern and South-Eastern Asia` missing the `(UN SDG)` suffix (8 raw → **7 canonical UN SDG regions**).
4. **Historical entity drift:** 18 `SiteID`s changed names over time, and some `SystemID`s upgraded `Computer`, `Manufacturer`, `Segment`, `Rmax`, `Rpeak`, `TotalCores`, or even relocated `SiteID`. Therefore:
   - `Sites` keeps the latest `SiteName` per `SiteID`.
   - `Systems` stores identity + latest `Computer` label + `MIN(YearAppear)`.
   - `Rankings` (PK: `(ListID, SystemID)`) stores exact per-list snapshot facts and foreign keys so **zero historical accuracy is lost**.

### Normalization Compliance (1NF, 2NF, 3NF — No Direct M:N)

- **1NF:** Every column holds an atomic scalar value; every table has an explicit Primary Key (`PK`).
- **2NF:** All composite-key non-key attributes (in `Rankings`, PK `(ListID, SystemID)`) depend on the **entire** composite key. List metadata (`ListYear`, `ListMonth`) is moved to `Lists`, and system-wide identity attributes are moved to `Systems`.
- **3NF:** All transitive dependencies are eliminated into lookup tables (`Continents`, `Regions`, `Countries`, `Sites`, `Manufacturers`, `Segments`). Note that `RegionID` and `ContinentID` are both independent direct attributes of `Countries` because UN SDG regions such as *Europe and Northern America (UN SDG)* and *Northern Africa and Western Asia (UN SDG)* span multiple continents (`Region ↛ Continent`).
- **No direct M:N:** Every relationship is strictly **1:N** (the M:N relationship between `Lists` and `Systems` is resolved via the associative fact table `Rankings`).

### Physical ER Diagram (Mermaid)

```mermaid
erDiagram
    Continents ||--o{ Countries : "classifies"
    Regions ||--o{ Countries : "groups (UN SDG)"
    Countries ||--o{ Sites : "contains"
    Sites ||--o{ Rankings : "hosts"
    Lists ||--o{ Rankings : "publishes"
    Systems ||--o{ Rankings : "appears in"
    Manufacturers ||--o{ Rankings : "builds"
    Segments ||--o{ Rankings : "categorizes"

    Continents {
        INT ContinentID PK "AUTO_INCREMENT"
        VARCHAR(50) ContinentName UK "NOT NULL (6 rows)"
    }

    Regions {
        INT RegionID PK "AUTO_INCREMENT"
        VARCHAR(100) RegionName UK "NOT NULL (7 rows)"
    }

    Countries {
        INT CountryID PK "AUTO_INCREMENT"
        VARCHAR(60) CountryName UK "NOT NULL (49 rows)"
        INT RegionID FK "NOT NULL"
        INT ContinentID FK "NOT NULL"
    }

    Sites {
        INT SiteID PK "Natural ID (522 rows)"
        VARCHAR(150) SiteName "NOT NULL (latest name)"
        INT CountryID FK "NOT NULL"
    }

    Lists {
        INT ListID PK "Natural ID (18 rows)"
        SMALLINT ListYear "NOT NULL, UK(Year,Month)"
        TINYINT ListMonth "NOT NULL, UK(Year,Month)"
    }

    Manufacturers {
        INT ManufacturerID PK "AUTO_INCREMENT"
        VARCHAR(100) ManufacturerName UK "NOT NULL (81 rows)"
    }

    Segments {
        INT SegmentID PK "AUTO_INCREMENT"
        VARCHAR(30) SegmentName UK "NOT NULL (6 rows)"
    }

    Systems {
        INT SystemID PK "Natural ID (1516 rows)"
        VARCHAR(255) LatestComputer "NOT NULL"
        SMALLINT FirstYearAppear "NOT NULL"
    }

    Rankings {
        INT ListID PK,FK "NOT NULL (9000 rows)"
        INT SystemID PK,FK "NOT NULL"
        SMALLINT RankPos "NOT NULL, UK(ListID,RankPos)"
        DECIMAL(18_2) Rmax "NOT NULL [raw TFlop/s col]"
        DECIMAL(18_2) Rpeak "NOT NULL [raw TFlop/s col]"
        INT TotalCores "NOT NULL"
        SMALLINT YearAppear "NOT NULL"
        VARCHAR(255) ComputerSpec "NOT NULL"
        INT ManufacturerID FK "NOT NULL"
        INT SegmentID FK "NOT NULL"
        INT SiteID FK "NOT NULL"
    }
```

---

## Task 3 — SQL DDL & ETL Pipeline (with Comments)

> *Pending `data/data.tsv` analysis — all table creation statements and commented SQL ETL statements (Extract → Transform → Load) will be mirrored here and in `db/` in Commit 3.*

---

## Task 4 — Web Application Features (Express 5 + Handlebars + HTMX 4.0.1)

1. Ordered sum of **Rpeak** by **Regions** and **Lists**.
2. Select a **List** → count of supercomputers per **Continent** (descending).
3. Select a **Country** → list of **Sites** in that country.
4. Select a **Country** and **List** → ordered list of **Segments** and total **Cores** per segment.
5. Select a **List** and search supercomputers with **Rank** in a range (`min` – `max`).
6. *(Creative feature — to be confirmed and implemented in Commit 10.)*

---

## Task 5 — Deployment with Docker Compose

- `Dockerfile` places the web application under `/app`.
- `compose.yaml` configures MySQL 8 with a `healthcheck` and automatic schema/ETL initialization, plus the Node.js web service waiting on `condition: service_healthy`.
- Uses default environment fallbacks so `git clone` followed by `docker compose up` starts cleanly without manual `.env` setup.
