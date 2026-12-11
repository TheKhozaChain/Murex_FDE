#!/usr/bin/env bash
# Run against a freshly seeded, dedicated lab database without the two lab indexes.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGDATABASE:?Set PGDATABASE to the dedicated lab database}"
# Keep all DDL transaction-local so failure or interruption restores the starting state.
# Ordinary builds produce the same index definitions as the concurrent deployment.
{
  echo 'BEGIN; SET LOCAL search_path = public;'
  explain() {
    printf '%s\n' "\\echo $1"
    echo 'EXPLAIN (ANALYZE, BUFFERS)'
    cat "$2"
  }
  explain baseline sql/exposure_report.sql
  explain sql_only sql/exposure_report_new.sql
  sed -n '/^CREATE INDEX CONCURRENTLY/,/;/p' migrations/deploy.sql | sed 's/CREATE INDEX CONCURRENTLY/CREATE INDEX/'
  explain index_only sql/exposure_report.sql
  explain combined sql/exposure_report_new.sql
  cat diagnostics/storage.sql
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1
