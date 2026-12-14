# Database performance lab

A standalone PostgreSQL lab for an end-of-day book exposure and P&L report. A fixed random seed generates counterparties, books, trades, legs and valuations. The schema, data and trading scenario are synthetic.

## SQL engineer

Use Node 22.13+, Python 3 and a local PostgreSQL server at 127.0.0.1. The local role needs permission to connect to postgres and create disposable databases. From the **repository root**, run the following commands.

```sh
npm ci
python3 -m venv database-performance-lab/.venv
export PYTHON=database-performance-lab/.venv/bin/python
"$PYTHON" -m pip install psycopg2-binary
npm run engineer -- --full --aud
```

For the complete portfolio, run `npm run engineer -- --full`. Omit `--full` for a 2,000-trade smoke run. Each successful measurement replaces `database-performance-lab/outputs/investigation.json` and the generated `review.json`. Save a copy between runs. The command exits 2 for a review hold and 0 when awaiting a decision. A measurement error stops the process before a new recommendation is generated.

1. Capture execution plans and identify repeated scans for the fixed EOD report.
2. Inspect loop counts for correlated leg counts and latest valuation lookups.
3. Compare the reviewed grouped rewrite, lookup indexes and combined change. The AUD variant adds the same currency predicate to both queries and independent controls.
4. Benchmark in a new database. Rehearse creation and removal of both indexes transactionally. The concurrent production-style scripts require separate lock testing.
5. Recompute exact differences from keyed report rows and independent totals. Any nonzero financial difference blocks the affected change.
6. Read the generated staging recommendation and rollback steps. The default ranks eligible improvements by median time. A faster result alone cannot authorise a release.
7. Import `investigation.json` under **Run a fresh benchmark or import evidence** in [SQL engineer](https://murex-fde-workbench.thekhoza.chatgpt.site/#engineer). Optionally ask the installed Chrome model to select a measured experiment. Request human approval, record a reason and export the packet before changing scope or leaving the page.

The browser only simulates review. It sends no notifications and makes no database changes. The SQL fingerprint detects template drift but does not authenticate uploaded evidence. Only use outputs you trust. The runner accepts fixed lab statements and never executes uploaded SQL or model output.

## Automated comparison

From this directory, use a local PostgreSQL server on 127.0.0.1 with a role that can connect to the postgres database and create databases. The runner uses the local PostgreSQL port and user settings. It creates a uniquely named database from template0 and drops that database in a cleanup step.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install psycopg2-binary
.venv/bin/python scripts/measure.py
.venv/bin/python scripts/measure.py --scale small --repeats 3 --out outputs/full.json
```

The default smoke run seeds 2,000 trades. The small run seeds 20,000. Each strategy gets a warm-up report, followed by 3 to 10 measured executions. Query order alternates within each index configuration. The runner checks unique group keys and exact decimal equality across all four reports. It records the first plan, every timing, the median and independent total differences. Add `--strict-totals` to exit unsuccessfully after saving evidence if any independent total differs.

The [published example](../data/postgres-benchmark.json) used PostgreSQL 14.18. The strict check fails on this fixture because summing rounded groups adds AUD 0.04 to MTM and AUD 0.01 to unrealised P&L. From the repository root, `npm run test:core` verifies the saved measurements, expected scan findings and model response checks without requiring a database.

## Run on a disposable database

Use PostgreSQL 16+, psql, Bash, Python 3 and psycopg2. Run these commands from this directory. Schema setup drops tables and seeding truncates them. Start with a new database reserved for this lab.

```sh
export PGDATABASE=trade_reporting_lab
createdb "$PGDATABASE"
psql -X -v ON_ERROR_STOP=1 -f sql/01_schema.sql
python3 -m venv .venv
.venv/bin/python -m pip install psycopg2-binary
.venv/bin/python scripts/seed_database.py --dbname "$PGDATABASE" --scale small
bash scripts/benchmark.sh
```

The small fixture generates 20,000 trades. The benchmark prints four execution plans and index sizes. Run it before deploying the indexes. It builds the two benchmark indexes inside a transaction and rolls them back. Timings depend on cache state, run order, server settings and hardware.

## Verify the report

Both queries group active counterparties' live and amended trades booked from 1 January 2026 by book, desk, asset class and sector. Each uses the latest valuation through 30 November 2026. The rewrite pre-aggregates leg counts and latest valuation dates and compares the trade date directly. The generator emits uppercase statuses and at most one valuation per trade and date, as assumed by the independent control query.

```sh
mkdir -p outputs
psql -Xq --csv -v ON_ERROR_STOP=1 -f sql/exposure_report.sql > outputs/baseline.csv
psql -Xq --csv -v ON_ERROR_STOP=1 -f sql/exposure_report_new.sql > outputs/optimized.csv
psql -Xq --csv -v ON_ERROR_STOP=1 -f sql/control_totals.sql > outputs/controls.csv
python3 scripts/reconcile_outputs.py outputs/baseline.csv outputs/optimized.csv
```

For an offline check, pass the two report CSVs in `evidence/` to the same script. The independent controls aggregate all trades before rounding. See [the measurement notes](evidence/measurements.md) for their comparison with the saved grouped report.

## Exercise deployment and rollback

The measured index-only strategy retains the legacy SQL. Its indexes cover valuation lookup by trade and descending date, and leg lookup by trade. Run each migration via psql in autocommit mode. Both set a one-second lock timeout. After an interrupted concurrent build, inspect index inventory and validity, run the rollback on the dedicated database and retry.

```sh
psql -X -v ON_ERROR_STOP=1 -f migrations/deploy.sql
psql -X -v ON_ERROR_STOP=1 -f diagnostics/validate.sql
psql -X -v ON_ERROR_STOP=1 -f diagnostics/storage.sql
psql -X -v ON_ERROR_STOP=1 -f migrations/rollback.sql
psql -X -v ON_ERROR_STOP=1 -f diagnostics/inventory.sql
```

Validation should return two rows with both flags true. After rollback neither lab index should appear in the inventory.

## Refresh the workbench snapshot

The SQL performance view reads a checked-in summary. It makes no database connection. From the repository root, regenerate the summary after updating the three evidence CSVs or the timing table.

```sh
python3 database-performance-lab/scripts/snapshot.py > data/lab-snapshot.json.tmp &&
  mv data/lab-snapshot.json.tmp data/lab-snapshot.json
npm run test:core
```

The generator checks group keys and compares all seven fields with decimal arithmetic. A mismatch between reports stops generation. Differences against the independent totals remain visible in the view. The test suite rebuilds the snapshot in memory and checks it against the committed JSON.
