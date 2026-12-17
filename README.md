# Murex FDE Workbench

**The risk batch passed. FX delta rose 18.4%. Would you release the report?**

Investigate a stale USD/JPY observation, trace AUD 12.8m of affected exposure and decide whether to approve a simulated recovery. Five independent checks determine whether the report can go out.

https://github.com/user-attachments/assets/f3958d04-0292-40c7-9381-31637263bf38

**[Download the 24-second MP4](https://github.com/TheKhozaChain/Murex_FDE/raw/refs/heads/main/public/media/fx-recovery.mp4)** · [Public simulation](https://murex-fde-workbench.thekhoza.chatgpt.site) · [Run locally](#run-locally) · [Architecture and controls](docs/solution-overview.md)

> All institutions, positions, guidance and actions are synthetic. A deterministic mock provider drafts the assessment. The workbench has no connection to a bank or production Murex environment.

## AI Engineering Benchmark Report

[Executive report (PDF, 3 pages)](public/reports/AI-Engineering-Benchmark.pdf) · [Read the report on GitHub](docs/engineering-benchmark.md) · [Explore the interactive charts](https://murex-fde-workbench.thekhoza.chatgpt.site/#benchmark)

Five models tackled four PostgreSQL reporting tasks. Three passed all four at first attempt. Compare query speed, cost per pass and the two feedback trials, including the unresolved failure.

## V5 Datamart incident engineer

[Open the overnight shift](https://murex-fde-workbench.thekhoza.chatgpt.site/#datamart) · [Six scenarios and walkthrough](docs/datamart.md)

A 07:00 risk report is missing 18 trades. Trace the failed partition, inspect the affected keys, approve a scoped recovery and reconcile the result before releasing the simulation. Try the offsetting breaks case to see how a balanced total can hide two incorrect trades. The recovery regression case demonstrates automatic rollback on a one-cent error.

## V4.3 Enterprise benchmark and recovery

**18 of 20 first attempts passed.** Sonnet, Astra and Fable passed every task. Mini exceeded the L2 index limit. Opus matched all 336 initial L4 comparisons but ran 12.6% slower than the baseline. Estimated API usage across the pilot was US$0.9724.

**19 of 20 passed after feedback.** Opus recovered on L4 at 3.151 ms, a 13.681× speedup against its retry baseline. Mini again exceeded the one-index limit on L2. The two retries cost an estimated US$0.08943, bringing the combined estimate to US$1.06186. [Inspect retry evidence](data/enterprise-recovery.json).

[Inspect the original results](data/enterprise-live.json) · [Try the two feedback experiments](database-performance-lab/autonomous/README.md#self-correction)

Each model had one attempt per task, with different effort settings and output limits. The pilot records task outcomes for this configuration. Recovery trials remain separate.

[Explore the four challenges](https://murex-fde-workbench.thekhoza.chatgpt.site/#leaderboard) · [Run locally](database-performance-lab/autonomous/README.md#enterprise-benchmark) · [PostgreSQL evidence](data/enterprise.json)

Run `npm run engineer:enterprise` after lab setup. The offline references test exposure, first-leg notional, valuation cutoffs and missing legs. The two hardest tasks allow no new indexes. All four reference queries passed on 2,000 synthetic trades. Paid model trials require explicit live mode.

## V4 SQL engineering

[Open the six-engineer leaderboard](https://murex-fde-workbench.thekhoza.chatgpt.site/#leaderboard) · [Watch the 30-second demo](https://murex-fde-workbench.thekhoza.chatgpt.site/media/sql-v4.mp4) · [Routing and evidence diagrams](docs/v4-architecture.md)

[![Watch the SQL benchmark demonstration](public/media/sql-v4.png)](https://murex-fde-workbench.thekhoza.chatgpt.site/media/sql-v4.mp4)

Five candidates passed the original PostgreSQL trial. GPT-5.4 Mini failed validation, then all three archived queries passed a separate [SQL-only replay](database-performance-lab/autonomous/README.md#v41-failure-analysis) at 133–139× speedup. Inspect exact results, index changes, API costs and separate offline repeat measurements.

## Try the workflow

1. Open **HVB-2847** and choose **Start investigation**. Select the timestamp finding to inspect the exact evidence. The observation predates the freshness cutoff by 47 hours.
2. Read the recommendation, review its scope and approve or reject it. Approval and execution are separate steps. After execution, inspect the before-and-after controls and **Download handover** for the decision, evidence and audit timeline.
3. Compare the other outcomes in the **Incident queue**. Filter by area or severity, then export the visible cases. The two previews are read-only.

## Run the autonomous SQL engineer locally

```sh
npm run engineer:setup
npm run engineer:auto -- --speedup 10
npm run engineer:route -- --case suite --trades 2000 --speedup 5 --repeats 7
```

Follow the printed local dashboard path to watch proposals, retries, reconciliation and rollback checks. Python 3.9+ runs the offline SQLite demo. The separate PostgreSQL runner creates a disposable cluster. Optional OpenAI, Anthropic and Ollama providers can propose restricted SELECT rewrites and index candidates. No changes reach production.

[Setup and controls](database-performance-lab/autonomous/README.md) · [AUD evidence](database-performance-lab/evidence/autonomous/aud.json) · [Portfolio hold](database-performance-lab/evidence/autonomous/portfolio.json) · [30 offline scenarios](database-performance-lab/evidence/autonomous/scores.csv)

Run `npm run engineer:tournament -- --case suite --repeats 3` for the [six-engineer leaderboard](database-performance-lab/autonomous/README.md#six-engineer-tournament). Cloud profiles require explicit live mode. Compare repeated outcomes, latency, cost per pass and verified query speedup.

Run `npm run engineer:compare -- --case suite` for a local comparison dashboard with a standard AUD query, a second query using trade legs and an all-currency hold. The [live comparison guide](database-performance-lab/autonomous/README.md#compare-offline-openai-and-claude) explains how to enable OpenAI and Claude, inspect individual trials and export costs and timing data.

## Investigate a slow end-of-day report

[Open SQL engineer](https://murex-fde-workbench.thekhoza.chatgpt.site/#engineer) · [Run the investigation locally](database-performance-lab/README.md#sql-engineer)

Start with **Full portfolio**. Follow the repeated valuation and leg scans, inspect the grouped SQL rewrite and two proposed indexes, then compare their timings. Even the fastest strategy stays on hold. All 504 grouped comparisons match, but independent controls differ by four cents on MTM and one cent on unrealised P&L.

Switch to **AUD only** to review a separately measured subset with exact controls. Compare the staging and rollback plans, request approval, record a reason and export the decision. Approval applies only to this simulated change. It cannot clear the full portfolio hold.

The site replays two measured runs and accepts fresh local evidence. An optional on-device model can prioritise a measured scan and choose a benchmarked change. The fixed SQL templates, exact decimal checks and approval rules stay independent of model output.

## Compare PostgreSQL plans

[Open the SQL plan analyser](https://murex-fde-workbench.thekhoza.chatgpt.site/#plans) and select **Repeated sequential scan** in the baseline. Switch to **Candidate tree** to see what changed after indexing. Expand **Reconciliation and raw timings** for SQL, rollback instructions and every sample.

On 20,000 synthetic trades, median execution time over three runs fell from **23,123.389 ms to 24.126 ms** with two indexes. The rewrite alone took 39.129 ms and the rewrite with indexes took 29.196 ms. All four strategies returned identical results across 72 groups and seven metrics. Two independent rounding differences remain. These [PostgreSQL 14 measurements](data/postgres-benchmark.json) are separate from the historical lab below.

**Use my plans** accepts one or two JSON plans in the browser. It shows measured times separately from estimates and cannot verify the underlying query results. Exported reviews omit SQL, relation names and filter text. **Review with local AI** optionally asks an already installed Chrome language model to prioritise a rule finding using codes and metrics. The explanation is a hypothesis. The model cannot execute SQL or change measurements. All analysis works without it.

## Explore the PostgreSQL lab

In **SQL performance lab**, select any of four recorded strategies. Adding two indexes to the original query cut the recorded runtime from 86,901.912 ms to 57.427 ms. Each timing comes from one historical run on synthetic data. Use [the reproduction guide](database-performance-lab/README.md) to benchmark on your own hardware.

The legacy and rewritten reports agree on **504 of 504** grouped comparisons. Select **Only differences** to see where independent grand totals differ. MTM is AUD 0.04 higher and unrealised P&L is AUD 0.01 higher when summing rounded groups. Both exceed a zero-cent tolerance. [Inspect the measurements](database-performance-lab/evidence/measurements.md).

## What the workbench does

The application models a controlled investigation workflow rather than an open-ended chat:

1. **Gather evidence.** Conventional TypeScript tools calculate timestamps, exposure, populations, reconciliations, materiality and batch state.
2. **Retrieve guidance.** Approved fictional runbooks retain source, version, trust and relevance metadata.
3. **Prepare a recommendation.** The provider separates facts, hypotheses, uncertainty, risk, action scope, validation and rollback, with citations.
4. **Validate independently.** Schema, citation, factual, confidence and policy checks can fail closed.
5. **Require a human decision.** Approval is tied to the exact recommendation version and evidence snapshot.
6. **Limit execution.** Only an incident-specific synthetic capability can run; arbitrary commands, SQL, generated code and external integrations are unavailable.
7. **Prove the outcome.** Fresh deterministic controls—not provider confidence—decide whether the case resolves or escalates.

## What AI assistance can—and cannot—do

AI assistance may organise evidence, propose hypotheses, explain uncertainty and draft a cited recommendation.

It does **not** establish source facts, validate its own citations, approve a decision, create an action capability, determine execution scope or mark an incident resolved. Those responsibilities remain with deterministic software, policy controls and accountable people.

[See the authority matrix](docs/solution-overview.md#5-who-controls-what).

## Three scenarios, three safe outcomes

All executable cases use the same orchestrator, provider contract, validation, policy, approval, audit, persistence and evaluation layers.

| Scenario | What it demonstrates | Safe outcome |
| --- | --- | --- |
| `HVB-2847` — unexpected FX delta | A successful batch used stale USD/JPY data affecting AUD 12.8m exposure | Approve one scoped synthetic recovery, then close only after five controls pass |
| `HVB-2829` — large commodities P&L | A material AUD 6.1m movement reconciles to market and position effects | Explain the movement, request Product Control review and avoid remediation |
| `HVB-2822` — liquidity population shortfall | A timeout and similar historical incident do not prove the current cause | First pass: fail closed and gather evidence; scoped recovery becomes available only after evidence expansion and review |

Two additional incidents in the interface are labelled previews rather than executable workflows.

## Governance and evidence

The reference implementation includes:

- evidence lineage and attributable retrieval;
- structured recommendation validation;
- scenario-specific policy and fail-closed behavior;
- recommendation-version-bound approval;
- action allow-lists and duplicate-execution protection;
- post-action evidence and deterministic resolution;
- persisted audit events and safe traces;
- three executable golden cases with 17 scored fields each—five remediation fields are non-applicable passes outside `HVB-2847`; and
- a test suite covering workflow behaviour, rendered views, evidence consistency and the production build.

Meaningful negative tests reject fabricated citations, unnecessary remediation, historical evidence presented as current proof, missing or stale approval, disallowed or duplicate action and failed validation.

This evidence supports the checked-in synthetic workflow. It does not establish live-model accuracy, production safety, regulatory compliance, operational scale or measured ROI. The [planned 30-case corpus](PLAN.md#evaluation-expectations) is not yet implemented.

## Run locally

Use Node.js 22.13 or later and npm. The snapshot verification test also uses Python 3 with the standard library.

```bash
npm install
npm run dev
```

Open the local URL printed by the development server. The local Cloudflare preview uses the `DB` D1 binding. Recreate and seed it with:

```bash
npm run db:reset
npm run db:seed
```

CI runs the full npm audit, including build tools, and fails on high or critical findings. Two npm overrides cover older transitive dependencies. Drizzle Kit’s loader uses esbuild 0.25.12 and the image rendering stack uses fflate 0.8.4. Recheck both when upgrading their parent packages.

Validate the repository with:

```bash
npm audit --include=dev --audit-level=high
npm run typecheck
npm run lint
npm test
npm run eval
```

For an offline check without a preview server, run `npm run test:core`. The full `npm test` also builds the app and starts a local preview for the HTTP checks.

Run one golden case with `npm run eval -- --case HVB-2847`, `HVB-2829` or `HVB-2822`.

## Documentation

- [Visual solution overview](docs/solution-overview.md) — primary enterprise communication asset
- [Executive brief](docs/solution-brief/executive-brief.md) — concise stakeholder handout
- [Scenario walkthrough](docs/solution-brief/scenario-walkthrough.md) — implemented case behavior
- [Technical brief](docs/solution-brief/technical-brief.md) — components, state transitions, APIs, persistence and tests
- [Governance and controls](docs/solution-brief/governance-and-controls.md) — controls, evidence and production gaps
- [Enterprise deployment vision](docs/solution-brief/enterprise-deployment-vision.md) — illustrative adoption path
- [AI decision boundaries](docs/ai-decision-boundaries.md) and [threat model](docs/threat-model.md) — concise authority and security references
- [Demo script](docs/demo-script.md), [FDE engagement framing](docs/fde-engagement.md) and [interview talking points](docs/interview-talking-points.md) — portfolio presentation support
- [Presentation diagrams](docs/diagrams/presentation/) — primary visual set
- [Technical diagram appendix](docs/diagrams/technical/) — detailed implementation and sequence diagrams

## Repository map

```text
app/                     User interface and validated API routes
data/                    Scenarios, lab snapshot, guidance and golden cases
database-performance-lab/ PostgreSQL queries, migrations and recorded evidence
public/media/            Short illustrated case film and poster
src/deterministic/       Reproducible fact collection
src/investigation/       Workflow orchestration and validation
src/policy/              Safety and approval rules
src/providers/           Synthesis interface and deterministic provider
src/persistence/         In-memory and D1 repositories
src/evaluation/          Golden evaluation runner
tests/                   Unit, integration, security and rendered checks
docs/                    Solution, technical and governance documentation
```

## Current boundaries

This is a portfolio simulation, not production software. It has no production authentication, tenant isolation, regulated retention, enterprise monitoring, real-model evaluation or production-safe recovery integration. Synthetic time-saving assumptions are not measured business outcomes.

Murex is a trademark of its respective owner. This independent educational project is not affiliated with or endorsed by Murex or any financial institution. It contains no proprietary source code, client data, production credentials or production connectivity.

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and the [MIT licence](LICENSE).
