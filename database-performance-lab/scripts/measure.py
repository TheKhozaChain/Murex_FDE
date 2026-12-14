"""Measure and reconcile fixed SQL on a disposable local PostgreSQL database."""
import argparse
import hashlib
import json
import statistics
from decimal import Decimal
import subprocess
import sys
import uuid
from pathlib import Path

import psycopg2
from psycopg2 import sql
from reconcile_outputs import NUM_COLS, KEY_COLS
from snapshot import CONTROL_COLS

ROOT = Path(__file__).resolve().parents[1]


def measure(conn, repeats, scope="portfolio"):
    def scoped(statement):
        marker = "AND c.is_active = TRUE"
        if scope == "aud":
            if statement.count(marker) != 1:
                raise ValueError("Unknown report scope")
            return statement.replace(marker, marker + " AND t.currency = 'AUD'")
        return statement

    deploy = (ROOT / "migrations/deploy.sql").read_text()
    rollback = (ROOT / "migrations/rollback.sql").read_text()
    cur = conn.cursor()
    cur.execute("SET LOCAL statement_timeout = '5min'; SET LOCAL search_path = public")
    cur.execute("SHOW server_version_num")
    version = int(cur.fetchone()[0]) // 10000
    cur.execute("SELECT count(*) FROM trades")
    trades = cur.fetchone()[0]
    queries = [(ROOT / "sql" / filename).read_text() for filename in
               ("exposure_report.sql", "exposure_report_new.sql")]
    queries = [scoped(query) for query in queries]
    controls = scoped((ROOT / "sql/control_totals.sql").read_text())
    cur.execute(controls)
    if [c.name for c in cur.description] != CONTROL_COLS:
        raise ValueError("Unexpected control schema")
    totals, = cur.fetchall()
    baseline = None
    runs = {}
    for indexed in (False, True):
        if indexed:
            # Use the same DDL without CONCURRENTLY so the transaction can roll back.
            cur.execute(deploy.replace("INDEX CONCURRENTLY", "INDEX"))
        for round_no in range(repeats):
            for i in (range(2) if round_no % 2 == 0 else (1, 0)):
                key = ("legacy", "rewrite")[i] + ("Indexed" if indexed else "")
                statement = queries[i]
                if round_no == 0:
                    cur.execute(statement)
                    if [c.name for c in cur.description] != KEY_COLS + NUM_COLS:
                        raise ValueError("Unexpected result schema")
                    rows = cur.fetchall()
                    groups = {row[:4]: row[4:] for row in rows}
                    if not rows or len(groups) != len(rows):
                        raise ValueError("Empty or duplicate group")
                    if baseline is None:
                        baseline = groups
                    if groups != baseline:
                        raise ValueError("Financial variance in " + key)
                    # Retain exact decimal strings so review can independently recompute every check.
                    runs[key] = {"samples": [], "rows": [
                        list(group) + [str(v) for v in groups[group]] for group in sorted(groups)
                    ]}
                cur.execute("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement)
                plan = cur.fetchone()[0][0]
                runs[key]["samples"].append(plan["Execution Time"])
                if round_no == 0:
                    runs[key]["plan"] = plan
    for run in runs.values():
        run["median"] = statistics.median(run["samples"])
    residuals = {field: str(sum(values) - total) for field, values, total in
                 zip(NUM_COLS, zip(*baseline.values()), totals)}
    # Rehearse the inverse migration on the same disposable data, without concurrent locking.
    check = "SELECT to_regclass('public.idx_tv_trade_date'), to_regclass('public.idx_tl_trade_id')"
    cur.execute(check)
    if not all(cur.fetchone()):
        raise ValueError("Missing candidate indexes")
    cur.execute(rollback.replace("INDEX CONCURRENTLY", "INDEX"))
    cur.execute(check)
    if any(cur.fetchone()):
        raise ValueError("Rollback left candidate indexes behind")
    conn.rollback()
    fingerprint = hashlib.sha256("\0".join(queries + [controls, deploy, rollback]).encode()).hexdigest()
    return dict(postgres=version, trades=trades, groups=len(baseline), scope=scope,
                sqlHash=fingerprint, rollbackVerified=True, totals=[str(v) for v in totals],
                comparisons=len(baseline)*len(NUM_COLS), residuals=residuals, runs=runs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scope", choices=["portfolio", "aud"], default="portfolio")
    parser.add_argument("--scale", default="smoke", choices=["smoke", "small"])
    parser.add_argument("--repeats", default=3, type=int, choices=range(3, 11))
    parser.add_argument("--out", type=Path, default=ROOT / "outputs/benchmark.json")
    parser.add_argument("--strict-totals", action="store_true",
                        help="Fail after saving evidence if any independent total differs.")
    args = parser.parse_args()
    db = "fde_lab_" + uuid.uuid4().hex
    admin = psycopg2.connect(host="127.0.0.1", dbname="postgres", connect_timeout=5)
    admin.autocommit = True
    with admin.cursor() as cur:
        cur.execute(sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(sql.Identifier(db)))
        try:
            conn = psycopg2.connect(host="127.0.0.1", dbname=db)
            try:
                with conn:
                    with conn.cursor() as setup:
                        setup.execute((ROOT / "sql/01_schema.sql").read_text())
                subprocess.run([sys.executable, str(ROOT / "scripts/seed_database.py"),
                                "--host", "127.0.0.1", "--dbname", db, "--scale", args.scale], check=True)
                result = measure(conn, args.repeats, args.scope)
            finally:
                conn.close()
        finally:
            cur.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(db)))
    admin.close()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(args.out, result["groups"], result["residuals"])
    for name, run in result["runs"].items():
        print(name, run["samples"], "median", run["median"], "ms")

    if any(Decimal(value) for value in result["residuals"].values()):
        print("Independent totals differ at zero tolerance.", file=sys.stderr)
        if args.strict_totals:
            sys.exit(1)


if __name__ == "__main__":
    main()
