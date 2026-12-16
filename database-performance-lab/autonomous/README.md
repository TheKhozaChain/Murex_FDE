# Autonomous SQL engineer

This local runner investigates synthetic end-of-day exposure queries. It can propose a new SELECT, build up to three indexes per trial, measure results, retry failures and prepare a staging review. The browser workbench remains a separate simulation. No credentials or running database are required for the default demo.

## Start here

From the repository root with Python 3.9+ and SQLite 3.31+:

```sh
npm run engineer:setup
npm run engineer:auto -- --trades 20000 --speedup 50
npm run engineer:auto -- --trades 20000 --currency ALL
```

Open the printed **index.html** while the investigation runs. It refreshes every two seconds and stops when the decision arrives. Expand a trial to inspect its plan, measured samples and changes. Every run has its own directory under `database-performance-lab/outputs/autonomous/`. Exit 0 means ready for human review, 2 indicates a hold or invalid arguments, and an execution error exits nonzero. Read the decision before using any output.

| Recorded example | Baseline median | Best tested | Decision |
|---|---:|---:|---|
| [AUD only](../evidence/autonomous/aud.json) | 3,593.23 ms | 2.26 ms | Review after two proposals, 504 exact comparisons and a second seed |
| [All currencies](../evidence/autonomous/portfolio.json) | 20,799.36 ms | 2,961.42 ms | Hold after the first comparison. MTM +4 cents and unrealised P&L +1 cent |

These are three-sample in-memory SQLite results with automatic temporary indexes disabled to exercise the scan problem. Measurements include fetching report rows and exclude setup, index construction, plan inspection and model time. They describe a deliberately slow synthetic query on one machine. They cannot establish PostgreSQL speed, analyst time saved or live model quality.

## V4 routing and history

`npm run engineer:route` runs the offline engineer first. Add `-- --live --engine postgres --trades 20000 --speedup 50 --budget-usd 2` to permit model escalation after access checks. Use `--models mini,sonnet` to restrict escalation. Without live mode no paid generations occur. Every selected model must pass preflight. The default tournament compares everyone, while routing ends at the first verified review or an independent discrepancy. Read the decision sequence in index.html. The JSON contains each model's score, history count, estimated cost and complexity flag.

The transparent heuristic uses the most recent 30 matching trials per engine, trade count, workload and model. Success is smoothed by one prior success and one failure. The median observed cost (or an initial token estimate) reduces priority. The extra first-leg lookup and targets of at least 100× increase the weight of prior success and favour the larger models. These weights are design choices. Performance on other workloads is unproven. Historical results affect routing only. They never approve a candidate.

Compared and routed trials write numeric summaries to `database-performance-lab/outputs/model-history.sqlite3`. A run and trial identifier prevent duplicates. A separate read-only six-entry snapshot supplies initial AUD evidence for the 20,000-trade PostgreSQL task. Local history stays off the public site. To examine repeated measurements, use `npm run engineer:tournament -- --case suite --repeats 7 --speedup 5`. Intervals resample the successful within-case trial medians 3,000 times with seed 42. Seven trials provide a descriptive estimate of timing noise on one machine. No interval is shown for fewer than five verified repeats.

SQLGlot checks the parsed statement and scopes before execution. Named CTEs and descriptive aliases are accepted. Base relations must be lab tables and the allowed expressions are deliberately limited. Run `npm run engineer:setup` once to install the pinned parser. For PostgreSQL, install the driver below as well.

## How the decision works

1. Generate the existing synthetic lab data and compute seven independent controls from raw positions in Python. SQLite uses integer cents and FX rates scaled by 10,000. PostgreSQL uses native numeric amounts. These fixtures have at most four significant FX decimal places.
2. Inspect the baseline plan. The offline algorithm infers keys from scans, equality joins and range predicates, then tries index combinations and a grouped rewrite of a correlated count. It is a bounded search. A model can propose other SELECTs and receives earlier plans, timings and rejection messages.
3. Validate proposals against a restricted SQL vocabulary and schema. The runner assembles DDL from column lists. Each trial runs in a transaction that rolls back. SQLite uses query-only mode for report execution. PostgreSQL changes to a restricted reader role for SELECTs.
4. Compare every group, key, order and amount exactly. Compare sums of rounded groups to independently rounded portfolio totals. Any original discrepancy blocks the scope even if the candidate reproduces it. A failed target or invalid candidate can trigger a retry, up to five attempts.
5. Replay the qualifying change with seed + 1, verify it against the fresh original and totals, then rehearse index creation and removal. A passing trial produces **change.md**, **candidate.sql**, **rollback.sql** and **evidence.json**. The change file carries the evidence digest. Humans review scope, scripts and operational risks separately. No production connection, automatic approval or deployment is provided.

## macOS Keychain

Run `npm run engineer:check -- --models mini,sonnet` once in Terminal. Enter your two API keys at the hidden prompts. After each provider accepts the key for the requested models, the CLI stores it in the default macOS Keychain and reads it back to confirm. Your next check or live run retrieves it automatically and repeats model access checks. macOS may ask you to allow Python access. The runner stores a generic password for each provider under `com.thekhozachain.murex-fde.sql-engineer`. Use only a trusted local Python installation and checkout.

An explicit OPENAI_API_KEY or ANTHROPIC_API_KEY environment variable takes precedence and is never saved automatically. Use `unset OPENAI_API_KEY ANTHROPIC_API_KEY` in the current shell before setup if both are already exported. To avoid Keychain reads and writes for one invocation, prefix it with `MUREX_KEYCHAIN=0`. Other platforms default to session-only prompts. Offline runs do not access Keychain.

To change or remove an entry, run one of these commands with `openai` or `anthropic` as the final argument.

```sh
npm run engineer:keys -- replace openai
npm run engineer:keys -- forget anthropic
```

Replacement checks Mini or Sonnet access before saving. A failed validation leaves the existing entry intact. Forgetting removes only the named local entry and does not revoke the provider key or unset a shell variable.

## Check credentials before benchmarking

All live comparisons, tournaments and single-provider CLI runs check the selected cloud models before database startup. To check access by itself run `npm run engineer:check` for all five models or `npm run engineer:check -- --models mini,astra,fable` for the retry subset.

The check reads model metadata using authenticated GET requests. No SQL, prompts or generation requests are sent. This confirms model visibility only. It cannot guarantee billing credit, generation permissions or future availability. A restricted key without model-read permission may fail here. HTTP 401 means authentication was rejected. Other statuses distinguish permission, availability, quota and connectivity issues. Any failed check stops the live command with exit code 2. Choose a smaller model list to exclude unavailable models.

## Six-engineer tournament

Run all three synthetic cases three times without paid API calls. The offline baseline executes locally and the five cloud profiles are marked skipped.

```sh
npm run engineer:tournament -- --case suite --repeats 3
```

To start a **paid** PostgreSQL comparison with the Python environment activated, use one AUD report first. This permits at most 15 API requests.

```sh
npm run engineer:tournament -- --live --engine postgres --trades 20000 --speedup 50 --budget-usd 2
```

The printed index.html refreshes between investigations. Open leaderboard.csv for standings, comparison.csv for trial details or comparison.json for the request ledger and evidence hashes. An individual trial links to its own plan, changes and controls. Use `--repeats 3` to run the same input three times. Each repeat starts with a new database using the same seed. The cloud order rotates to reduce ordering effects. Execution is sequential to avoid database contention.

| Profile | Model | Input / output USD per million tokens |
|---|---|---:|
| offline | Local plan rules, always included | 0 / 0 |
| mini | GPT-5.4 mini | 0.75 / 4.50 |
| sonnet | Claude Sonnet 5.5 | 2 / 10 |
| opus | Claude Opus 5.5 | 4 / 20 |
| astra | GPT-6.3 Astra | 8 / 40 |
| fable | Claude Fable 5.2 | 8 / 40 |

For a subset, pass profile names to the comparison command. This paid example sets individual reasoning effort and maximum generated tokens. Access depends on the API account.

```sh
npm run engineer:compare -- --live --models astra,fable --engine postgres --trades 20000 --speedup 50 --effort astra=medium --effort fable=medium --tokens astra=6000 --tokens fable=6000 --budget-usd 2
```

Each profile defaults to the provider's own effort and 4,000 output tokens per attempt. Accepted limits are 256 through 32,000. Use low, medium, high or xhigh for all profiles, none for mini only, and max for the other four. Identically named effort levels can consume different amounts of compute. Astra uses the Responses API. Mini uses Chat Completions and Claude uses Messages.

### Spending and scoring

The comparison command uses a shared USD 1 estimated budget by default. Each run starts a fresh budget. Before sending a request, the runner reserves the model's full output allowance plus one input token per serialized request byte and 2,048 tokens of overhead. If that reservation exceeds the remaining budget the request is blocked. With valid usage, the runner replaces the reservation with estimated charges. Network failures retain the reservation. Missing usage or usage above the reservation stops further paid calls. Check the ledger for unconfirmed reservations. This is a local estimate based on [OpenAI](https://developers.openai.com/api/docs/models/gpt-6.3-astra) and [Claude](https://platform.claude.com/docs/en/models/overview) standard rates. Provider billing, taxes, account limits and price changes are outside the runner's control. Recheck rates before spending. These budget controls apply to compare and tournament, not standalone engineer:auto or engineer:eval.

Accuracy is the share of planned cases that pass all required gates. A correct portfolio hold counts as a pass only with exact groups and independent discrepancies. Skipped, interrupted or mismatched entries cannot rank. Cost per pass, median total latency and median verified query speedup rank only engineers with perfect decisions. Holds never contribute to query speedup. Timing variability uses the largest within-case coefficient of variation of repeated successful query medians. Ties share a rank. Cost excludes local compute and labour. An offline-only run cannot establish a cloud winner.

## Compare offline, OpenAI and Claude

From the repository root, run the three-case SQLite demo without network calls.

```sh
npm run engineer:compare -- --case suite
```

For a paid comparison on a disposable PostgreSQL cluster, first activate the Python environment described below. Start with the AUD case, which permits up to six paid requests across the two models.

```sh
npm run engineer:compare -- --live --engine postgres --trades 20000 --speedup 50
```

The command uses OPENAI_API_KEY and ANTHROPIC_API_KEY when set. In an interactive terminal it prompts privately for missing keys. A rejected key gets one hidden retry. Empty input cancels the live run. On macOS, verified interactive keys are saved as described above. Keep credentials out of command arguments and evidence. Only the built-in synthetic reports, schema, plans, timing and each provider's own trial history go to the APIs. The live command does not accept custom SQL files.

Open the printed comparison page during the run. It refreshes automatically and links to each individual investigation. The same folder contains comparison.json and comparison.csv. Each completed run records a SHA-256 hash of the underlying evidence. A missing key, request failure or mismatched baseline cannot earn a passing score. Live runs return a nonzero exit status for skipped or failed comparisons.

| Case | Workload | Passing result |
|---|---|---|
| aud | Standard AUD exposure report, seed 42 | Meet both targets and pass the fresh-seed and rollback checks |
| leg-notional | AUD rates, 28 November, seed 7331. An additional correlated lookup reads the first leg's notional | Match the canonical report on both seeds and meet both targets |
| portfolio | All currencies, seed 42 | Reproduce the original grouped results and hold on independent discrepancies |

Use `--case leg-notional`, `--case portfolio` or `--case suite`. The full suite permits up to 18 paid requests by default. The three cases belong to one report family. A successful review only establishes eligibility for human review in this synthetic lab.

Every contender starts with a new database, the same generator seed, original SQL, scope and performance targets. The runner compares hashes of ordered baseline groups, totals and run settings. Each uses its own three-sample baseline so timing noise can vary. Elapsed time includes database creation and regression checks. Proposal time includes model latency. The dashboard displays speedup only for eligible reviews. Exact trials count grouped matches even if a portfolio control blocks release.

The default estimates use standard USD rates per million input/output tokens for [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) (0.75 / 4.50) and [Claude Sonnet 5.5](https://platform.claude.com/docs/en/models/overview) (2 / 10). Check current prices before running. The estimate ignores discounts, cache pricing and other fees. Set `--openai-model` or `--anthropic-model` to compare other compatible models. Custom replacements for the mini and sonnet profiles require `--openai-rates INPUT OUTPUT` or `--anthropic-rates INPUT OUTPUT`. The request limit is controlled by `--attempts` per provider per case. It is not a spending cap.

## PostgreSQL

Install PostgreSQL locally with initdb and pg_ctl on PATH. Run as an ordinary user with permission to allocate shared memory and create a private Unix socket. A dedicated cluster is created in a temporary directory with TCP disabled and removed on normal exit. No existing database is needed.

```sh
python3 -m venv database-performance-lab/.venv
source database-performance-lab/.venv/bin/activate
python -m pip install psycopg2-binary
npm run engineer:auto -- --engine postgres --currency AUD --speedup 10
```

The PostgreSQL CI job exercises both decisions. The recorded JSON examples above are SQLite only.

## Models and cost

The default offline provider makes zero network calls. Select a model explicitly. For OpenAI or Anthropic, set OPENAI_API_KEY or ANTHROPIC_API_KEY in the process environment. For Ollama, start a local service with an installed chat model. Replace MODEL_ID with a supported model name.

```sh
npm run engineer:auto -- --provider ollama --model MODEL_ID
npm run engineer:auto -- --provider openai --model MODEL_ID --attempts 2
npm run engineer:auto -- --provider anthropic --model MODEL_ID --attempts 2
```

Cloud runs send synthetic query text, schema names, plan details and attempt history to the selected provider. Requests may incur fees. Supply both `--input-price` and `--output-price` in USD per million tokens for a simple estimate. Cached usage and provider-specific fees can differ. Timing and token estimates do not establish ROI.

## Custom reports and evaluation

Use `--report path.sql` with offline or Ollama for a local synthetic variant. Start with the original field from evidence.json. Preserve the engine dialect, aliases, output order, trading scope and literals. The validator permits a narrow SELECT or WITH vocabulary, including descriptive aliases. It rejects comments, arbitrary object names and extra statements. The supplied baseline must match the canonical report. Keep sensitive and untrusted inputs out of this lab. A private database and syntax checks do not provide OS isolation or mathematical proof of equivalence.

Options include `--scope all|bonds|fx|rates|swaps`, `--currency AUD|USD|GBP|EUR|JPY|NZD|ALL`, `--date 2026-11-27|2026-11-28|2026-11-30`, `--trades 2000|20000`, `--target-ms 2000`, `--speedup 2`, `--samples 1|3|5` and `--timeout-ms 90000` per statement.

```sh
npm run engineer:test
npm run engineer:eval -- --speedup 10
```

The [recorded suite](../evidence/autonomous/scores.csv) crosses five instrument scopes, three dates and two currency scopes on 30 distinct 2,000-trade seeds. The frozen expectations are 15 AUD reviews and 15 portfolio holds. They exercise a single report family. Score each hold only when an actual baseline discrepancy exists. Speedup describes the fastest measured candidate, including held trials. The suite defaults to offline. Passing a live provider explicitly can generate up to 150 model requests.

## V4.1 failure analysis

The trial CSV, JSON and HTML show the failure category and underlying reason. A deliberate portfolio hold that matches the expected controls passes. A provider outage or exhausted budget says nothing about SQL quality. The category describes the final attempt. Inspect the trial evidence for earlier attempts.

### Replay the archived Mini trial

With the PostgreSQL lab prerequisites and SQL parser installed, run from the repository root.

```sh
python3 database-performance-lab/autonomous/replay_mini.py
```

The [original trial](../../data/sql-tournament.json) failed validation on all three attempts. The old validator rejected the names `latest_v` and `latest`. Each [saved SQL statement](mini/) is replayed independently with 20,000 synthetic trades, seed 42 and a matching baseline row hash. The thresholds are 50× and 2,000 ms. Only candidates that meet both thresholds and reconcile advance to seed 43 and the rollback check.

The old evidence retained SQL previews under the 9,000-character cap but no index specifications. The replay adds no indexes and makes no generation calls. Use the per-attempt medians relative to their own baselines. The runner hardware differs from the original tournament. [Replay evidence](../../data/mini-replay.json) stays separate from historical rankings.

## Enterprise benchmark

Use the PostgreSQL lab environment with the Python requirements, psycopg2 and PostgreSQL utilities on PATH. Run from the repository root.

```sh
npm run engineer:setup
npm run engineer:enterprise
```

This runs four deterministic SQL references without contacting providers. Open the printed local HTML path. Each case runs on 2,000 synthetic trades, measures the median of three query samples and requires at least 2× speedup within 2,000 ms. The reference uses grouped joins without new indexes. It checks feasibility and is excluded from model rankings.

| Level | Report task | New indexes allowed |
| --- | --- | ---: |
| l1-exposure | Compute AUD exposures and seven exact measures by book and sector | 3 |
| l2-notional | Calculate first-leg notional for rates trades at an earlier cutoff | 1 |
| l3-asof | Ignore later prices and fall back across missing valuation snapshots | 0 |
| l4-sparse | Preserve trades without legs and fall back to trade notional | 0 |

The two hardest levels remove some cutoff snapshots. Level 3 also removes legs on the second seed. Level 4 removes legs on both. Candidates must match ordered financial groups, independent totals and a second seed, then pass rollback verification. Each trial has a fresh database. Repeats rotate cloud order and reuse matched fixtures.

### Optional paid comparison

```sh
npm run engineer:check
npm run engineer:enterprise -- --live --attempts 1 --budget-usd 3
```

This pilot permits up to 20 generation requests. The ledger reserves estimated costs before requests. A budget stop can leave some models incomplete. The limit applies to estimates, with actual billing determined by the provider. The default profiles use their configured model settings. Use the same token and effort overrides when reproducing a run.

For a larger test choose `--trades 20000 --speedup 50` and recalibrate the references offline before using paid calls. Select one level with `--case l4-sparse`. Increase `--repeats` for repeatability. A single pilot cannot establish model superiority. Inspect trial evidence before attributing a failure to the model. Compare USD per pass within a level, including the cost of failed attempts. Missing usage, an inconsistent baseline or an incomplete level prevents a cost score. A reference miss means the workload needs investigation before drawing conclusions.

## Self-correction

The [two live retries](../../data/enterprise-recovery.json) link to their original attempts by SHA-256. Opus passed all 336 initial comparisons and the second-seed and rollback checks. Mini exceeded the index cap again. One of two failed tasks recovered without escalation. The archive exporter checks each reference and retry against its original workload fingerprint and reconciles the two metered requests. The dashboard keeps the original scores and reports retry costs separately.

The [first-attempt archive](../../data/enterprise-live.json) contains the 20 cloud trials and four matching local references. The exporter checks each trial hash, workload fingerprint, verdict and metered request against the original local run. Historical results stay fixed. The public dashboard uses the archived first attempts and retries only and cannot access credentials or start a generation.

Use the same PostgreSQL lab setup as the enterprise benchmark. Preview without making requests.

```sh
npm run engineer:recover
```

To request one paid correction each from Mini on L2 and Opus on L4, run the following locally.

```sh
npm run engineer:recover -- --live --budget-usd 1
```

The runner first checks provider access, then recalibrates each reference and checks the original baseline fingerprint on 2,000 trades. A reference miss skips the paid attempt. The requesting model sees the archived synthetic SQL, rejection or timing and available plan. Mini’s rejected index list was not retained. The new proposal must comply with the original index limit. A pass requires the original performance gates, exact financial results, second seed and rollback checks.

Use `--repeats 5` for five independent corrections per failure. Each begins with the same archived feedback. Add `--escalate sonnet` to allow a single fallback per unsuccessful correction for generation, validation or performance failures. The fallback provider receives the original synthetic feedback and the new failure summary. Financial discrepancies and changed baselines stop that chain. API errors and budget stops end the run. The default estimated budget is US$1. Provider billing can differ.

Inspect the printed recovery.json path for original cost, additional cost, attempts and outcomes. A fallback success is recorded separately from a self-correction. Each trial folder holds local evidence. The CI recovery exercise substitutes deterministic responses and never counts as a paid trial.

For a separate scale test use `npm run engineer:enterprise -- --trades 20000 --repeats 5`. Calibrate offline before enabling live mode. A changed population is a new experiment and cannot be credited as recovery on the archived fixture.
