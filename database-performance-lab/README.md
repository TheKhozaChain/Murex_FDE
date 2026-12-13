# Database performance lab

A standalone PostgreSQL lab for an end-of-day book exposure and P&L report. A fixed random seed generates counterparties, books, trades, legs and valuations. The schema, data and trading scenario are synthetic.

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
