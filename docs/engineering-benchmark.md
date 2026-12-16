# AI Engineering Benchmark Report

**16 December 2026 · Murex FDE Workbench · V4.3 pilot**

[Executive report (PDF, 3 pages)](../public/reports/AI-Engineering-Benchmark.pdf) · [Interactive charts and printable report](https://murex-fde-workbench.thekhoza.chatgpt.site/#benchmark) · [Inspect individual trials](https://murex-fde-workbench.thekhoza.chatgpt.site/#leaderboard) · [First-attempt data](../data/enterprise-live.json) · [Recovery data](../data/enterprise-recovery.json)

## Decision summary

**Start with Sonnet for a broader evaluation.** Claude Sonnet 5.5, GPT-6.3 Astra and Claude Fable 5.2 each passed all four tasks on the first attempt. Sonnet had the lowest estimated spend among them at US$0.09113. Astra had the highest median query speedup among the three at 10.90× and the shortest median trial at 11.43 seconds.

**No task demonstrated a need for the most expensive model.** Fable cost 5.38 times as much as Sonnet for the same four passes. Its query did run faster on three of the four tasks. A team deciding whether to pay more would need to value those milliseconds using real execution frequency, database costs and service deadlines.

**Keep the known SQL fixes.** A purpose-built reference query passed every task without a paid API call. Its engineering and maintenance cost was outside this pilot. Use the reference for covered cases and test models on unfamiliar failures.

## First-attempt results

Twenty proposals across five models passed 18 times, at an estimated total of US$0.97242525. Costs use reported token counts and configured rates. They are estimates in US dollars, rounded here for display.

| Model | Passed | Total USD | USD per pass | Median trial | Median speedup |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-5.4 Mini | 3/4 | 0.0136 | 0.0045 | 6.79 s | — |
| Claude Sonnet 5.5 | 4/4 | 0.0911 | 0.0228 | 14.07 s | 9.32× |
| GPT-6.3 Astra | 4/4 | 0.1320 | 0.0330 | 11.43 s | 10.90× |
| Claude Opus 5.5 | 3/4 | 0.2452 | 0.0817 | 24.72 s | — |
| Claude Fable 5.2 | 4/4 | 0.4905 | 0.1226 | 25.86 s | 10.50× |

Cost per pass includes rejected attempts. Trial time covers database setup, proposal generation and the checks reached. Early rejection can shorten a trial. The overall speedup is the median of four task speedups and is withheld for incomplete success to avoid rewarding selective failures.

### Query speedup by task

Each factor divides the original query median by the candidate median on the same trial. The minimum was 2× with a 2,000 ms ceiling. A value below 1× means a slowdown.

| Engineer | L1 Exposure | L2 First-leg notional | L3 Valuation cutoff | L4 Missing legs |
| --- | ---: | ---: | ---: | ---: |
| Mini | 10.36× | Rejected | 3.48× | 8.45× |
| Sonnet | 10.80× | 4.95× | 12.31× | 7.84× |
| Astra | 37.80× | 10.09× | 11.71× | 8.63× |
| Opus | 40.39× | 14.35× | 5.08× | **0.89×** |
| Fable | 15.53× | 12.82× | 8.18× | 8.17× |
| SQL reference | 15.35× | 5.05× | 13.74× | 13.01× |

Opus led L1 and L2 yet missed L4. The task breakdown matters when selecting a model for a specific reporting workflow.

## What feedback changed

Each failed model received one correction opportunity with its original SQL and available diagnostic feedback. Neither used a fallback model.

- **Mini, L2.** Both proposals exceeded the one-index limit. Neither ran, so correctness and speed remain unknown. The retry cost US$0.003846.
- **Opus, L4.** The first query matched 336 financial comparisons but took 48.6534 ms against 43.2187 ms originally. The corrected query took 3.151 ms against a fresh 43.11 ms baseline. It achieved 13.68× speedup and passed the second seed and rollback checks. The retry cost US$0.085584.

One recovery brought the total to **19 of 20 tasks passed** for US$1.06185525 including retries. Two retries cannot establish a general recovery rate.

## Cost scenario

At 10,000 monthly tasks split evenly between the four workloads, scale the observed spend per model by 10,000 ÷ 4. Including the observed retries, projected monthly API costs are US$43.51 for Mini, US$227.83 for Sonnet, US$330.04 for Astra, US$826.96 for Opus and US$1,226.30 for Fable. Mini still has an unresolved case. These projections exclude human review, infrastructure, maintenance and remediation. They are unsuitable as a production budget on their own.

## Method and limitations

- Each task used a disposable PostgreSQL database with 2,000 synthetic trades. Matched fingerprints checked baseline rows, controls and workload settings. The four cases allowed three, one, zero and zero new indexes respectively.
- Each model supplied one proposal per task. Query medians used three timing samples. Candidates had to preserve ordered financial groups and independent totals, meet both speed targets and pass a fresh seed and rollback rehearsal.
- Astra and Fable used medium effort with 12,000 output tokens allowed. The other models used default effort and a 4,000-token cap. Settings, fixed ordering and a small workload can influence outcomes.
- This study covers the enterprise pilot only. The earlier 20,000-trade tournament, CI calibration runs, SQLite repeats and V5 simulation are separate experiments. No production banking data was used.
- Timing samples describe a single generated solution. To estimate reliability, run repeated independent proposals on unseen workloads with rotated ordering and comparable settings. Track failure categories, review time and incremental successes per dollar. Require independent reconciliation and explicit human approval before operational changes.

[Benchmark runner and reproduction guide](../database-performance-lab/autonomous/README.md#enterprise-benchmark) · [Feedback protocol](../database-performance-lab/autonomous/README.md#self-correction) · [Calculation code](../src/evaluation/engineering-benchmark.ts)
