# Recorded EOD benchmark

These are historical measurements from the source project. Each figure is a single reported execution time. The source summary provides no repeated-run distribution or raw execution plans.

| Report SQL | Extra indexes | Execution time (ms) |
|---|---|---:|
| Legacy | None | 86,901.912 |
| Legacy | Valuation and leg indexes | 57.427 |
| Rewritten | None | 219.824 |
| Rewritten | Valuation and leg indexes | 117.719 |

The legacy SQL with both indexes was fastest in the recorded run. The valuation index used 1.901 MB and the leg index 0.647 MB, totalling 2.548 MB (decimal).

## Reconciliation

The saved baseline and rewritten reports agree exactly for 72 groups and seven metrics (504 comparisons). The independent controls cover 5,872 trades and 8,800 legs. Summing the rounded group values and subtracting the independently rounded grand total gives +0.04 AUD for MTM and +0.01 AUD for unrealised P&L. The other five differences are zero. The two AU-dollar residuals are consistent with rounding at different aggregation levels. A zero-cent grand-total criterion remains unmet for those two fields.
