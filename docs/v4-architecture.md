# SQL engineering in V4

[Inspect the six results](https://murex-fde-workbench.thekhoza.chatgpt.site/#leaderboard) · [Run the lab](../database-performance-lab/autonomous/README.md)

## How a case reaches review

The router starts with local rules. In live mode it checks selected models before database setup. This checks credentials and model visibility. Providers can still reject generation or billing. The router ranks eligible alternatives using comparable trial outcomes, estimated API cost and a complexity heuristic for leg lookups and high speedup targets.

```mermaid
flowchart TD
  A[Start with local rules] --> B[Parse SQL and enforce report scope]
  B -->|Allowed| C[Benchmark in disposable database]
  B -->|Rejected| D{Eligible fallback within budget?}
  C -->|Target missed| D
  D -->|Yes| E[Try next ranked model]
  E --> B
  D -->|No| H[Hold]
  C -->|Target met| F[Check keyed results, totals, fresh seed and rollback]
  F -->|Verified| G[Human review]
  F -->|Discrepancy| H
  C -->|Financial regression| H
```

A changed baseline or failed control stops escalation for the case. Review grants no deployment authority. The portfolio scenario deliberately exercises the hold path.

## Where the evidence goes

```mermaid
flowchart TD
  A[Synthetic trades] --> B[Local lab]
  B --> C[Private trial evidence and SQL]
  B --> D[Local SQLite model history]
  D --> E[Future routing decisions]
  C --> F[Verified PostgreSQL summary]
  B --> G[Offline SQLite repeat summary]
  F --> H[Public read-only leaderboard]
  G --> H
```

The published board uses static summaries. It has no access to local credentials, history or databases. The PostgreSQL snapshot covers 20,000 trades in two sessions. Each timed row shows one trial with three measurements. Mini was rejected before timing. The offline SQLite panel covers 2,000 trades and seven runs per case. Its 95% bootstrap intervals describe variation across run medians for that fixture. They cannot rank the cloud models.

API costs use reported token usage and configured prices. Projected time savings cover query runtime only. Index construction, write overhead and operational review still require separate assessment.
