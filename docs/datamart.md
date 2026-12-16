# V5 Datamart incident engineer

[Open the overnight shift](https://murex-fde-workbench.thekhoza.chatgpt.site/#datamart)

The Sydney risk report is due at 07:00 on 1 December 2026. The close manifest covers 240 synthetic valuations across AUD-RATES and AUD-FX. The engine checks the source against the manifest, then compares the Datamart to the source by trade ID, book, date and integer AUD cents. The report starts on hold.

## Three-minute walkthrough

1. Start with DM-501. Expand **Original trade exceptions** and confirm the missing rows belong to AUD-FX. Review the suggested partition and the unaffected book.
2. Enter a reason such as “The extract matches the close manifest and all missing keys belong to AUD-FX.” Choose **Approve recovery**. Check that the row count remains 222.
3. Choose **Run recovery**. Verify all six checks and compare the original evidence with the current totals. Choose **Release simulation** or give a reason and **Roll back**.
4. Download the JSON handover before resetting or reloading. It includes original controls, attempted repair, current controls, exception records and the decision timeline.
5. Repeat on DM-506. The staged repair changes one amount by a cent. Inspect the failed attempt in the handover and check that the current rows match the original snapshot.

## Scenario guide

| Incident | Evidence | Expected decision |
| --- | --- | --- |
| DM-501 | Worker disconnect leaves 18 missing FX trades | Rebuild AUD-FX and verify |
| DM-502 | A retry appends six duplicate keys | Replace AUD-RATES without appending |
| DM-503 | 12 valuations from 27 November | Rebuild AUD-RATES and notify the reporting owner of the forecast breach |
| DM-504 | Two FX amounts differ by opposite A$12,500 adjustments | Withhold release despite a balanced total |
| DM-505 | Only 225 trades arrive from upstream | Escalate to Upstream Operations and block local repair |
| DM-506 | Post-repair control detects an extra cent | Restore the original 222 rows and escalate |

## Operating boundaries

The browser runs deterministic checks and recommendations. No model calls, credentials, bank feeds or real job scheduler are involved. A reason records a simulated decision, with no identity verification. Each incident retains its own in-memory state until reset or page reload. Downloaded handovers include the text entered by the user. Keep it synthetic.

The forecast adds two simulated minutes for approval, eight for partition replacement and controls, and two for release. **Wait 5 min** advances only the simulation. A projected breach requires notification in the scenario. No notification is sent. A late forecast never relaxes a control.

The [engine](../src/datamart/engine.ts) and [integration tests](../tests/integration/datamart.test.ts) can be exercised with `npm run test:core`.
