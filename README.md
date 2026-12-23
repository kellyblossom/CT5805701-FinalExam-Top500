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

> *Pending `data/data.tsv` analysis — Mermaid `erDiagram` (no direct M:N relationships, conforming to 1NF, 2NF, and 3NF) will be added in Commit 2.*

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
