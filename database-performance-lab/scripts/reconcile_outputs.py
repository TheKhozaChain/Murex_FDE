#!/usr/bin/env python3
"""
Compares baseline vs optimized EOD report CSV outputs with zero-cent tolerance.

Usage:
    python scripts/reconcile_outputs.py evidence/baseline_report.csv evidence/optimized_report.csv
"""

import csv
import sys
from decimal import Decimal

KEY_COLS = ["book_code", "desk_name", "asset_class", "counterparty_sector"]
NUM_COLS = [
    "trade_count", "total_leg_count", "total_notional",
    "total_mtm_aud", "total_realized_pnl_aud", "total_unrealized_pnl_aud", "total_dv01"
]


def load_csv(path):
    rows = {}
    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != KEY_COLS + NUM_COLS:
            raise ValueError(f"Unexpected report columns in {path}")
        for r in reader:
            key = tuple(r[k] for k in KEY_COLS)
            if key in rows:
                raise ValueError(f"Duplicate report group in {path}: {key}")
            rows[key] = r
    if not rows:
        raise ValueError(f"Empty report: {path}")
    return rows


def main():
    if len(sys.argv) != 3:
        print("Usage: python scripts/reconcile_outputs.py <baseline.csv> <optimized.csv>")
        sys.exit(1)

    base = load_csv(sys.argv[1])
    opt = load_csv(sys.argv[2])

    print(f"Baseline rows:  {len(base)}")
    print(f"Optimized rows: {len(opt)}")

    mismatches = 0
    all_keys = sorted(set(base.keys()) | set(opt.keys()))
    for k in all_keys:
        if k not in base or k not in opt:
            print(f"[MISSING KEY] {k}")
            mismatches += 1
            continue
        for col in NUM_COLS:
            v1 = Decimal(base[k][col])
            v2 = Decimal(opt[k][col])
            if v1 != v2:
                print(f"[DIFF] {k} | {col}: baseline={v1} vs optimized={v2} (diff={v2 - v1})")
                mismatches += 1

    if mismatches == 0:
        print(f"Numerical comparisons: {len(base) * len(NUM_COLS)}")
        print("RECONCILIATION PASSED: 0 variances across all keys and financial metrics.")
        sys.exit(0)
    else:
        print(f"RECONCILIATION FAILED: {mismatches} discrepancies found.")
        sys.exit(2)


if __name__ == "__main__":
    main()
