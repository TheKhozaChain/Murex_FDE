"""Build the read-only workbench snapshot from the committed lab evidence."""
import csv
import json
import re
from decimal import Decimal
from pathlib import Path

from reconcile_outputs import NUM_COLS, load_csv

EVIDENCE = Path(__file__).resolve().parents[1] / "evidence"
CONTROL_COLS = ["total_trades", "total_legs", *["grand_" + col for col in NUM_COLS[2:]]]


def snapshot(directory):
    base = load_csv(directory / "baseline_report.csv")
    rewrite = load_csv(directory / "optimized_report.csv")
    if base.keys() != rewrite.keys():
        raise ValueError("Report group keys differ")
    with (directory / "control_totals.csv").open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != CONTROL_COLS:
            raise ValueError("Unexpected control columns")
        control, = reader

    metrics = []
    for field, total in zip(NUM_COLS, CONTROL_COLS):
        values = [Decimal(row[field]) for row in base.values()]
        independent = Decimal(control[total])
        if not independent.is_finite() or any(not value.is_finite() for value in values):
            raise ValueError(f"Non-finite metric: {field}")
        for key, value in zip(base, values):
            if Decimal(rewrite[key][field]) != value:
                raise ValueError(f"Group mismatch: {key} / {field}")
        grouped = sum(values)
        metrics.append(dict(field=field, grouped=str(grouped), independent=str(independent),
                            delta=str(grouped - independent)))

    notes = (directory / "measurements.md").read_text(encoding="utf-8")
    rows = re.findall(r"^\| (Legacy|Rewritten) \| (None|Valuation and leg indexes) \| ([0-9,.]+) \|$", notes, re.M)
    if len(rows) != 4 or len({(sql, indexes) for sql, indexes, _ in rows}) != 4:
        raise ValueError("Expected four distinct recorded strategies")
    strategies = [dict(sql=sql, indexed=indexes != "None", ms=float(ms.replace(",", "")))
                  for sql, indexes, ms in rows]
    if any(strategy["ms"] <= 0 for strategy in strategies):
        raise ValueError("Invalid measured time")
    return dict(strategies=strategies, groups=len(base), metrics=metrics)


if __name__ == "__main__":
    print(json.dumps(snapshot(EVIDENCE), indent=2))
