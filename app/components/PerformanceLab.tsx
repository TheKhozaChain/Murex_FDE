"use client";

import { useState } from "react";
import { strategies, metrics, groups } from "../../data/lab-snapshot.json";

const repo = "https://github.com/TheKhozaChain/Murex_FDE/blob/main/database-performance-lab";
const labels: Record<string, string> = {
  trade_count: "Trades", total_leg_count: "Legs", total_notional: "Notional",
  total_mtm_aud: "MTM · AUD", total_realized_pnl_aud: "Realised P&L · AUD",
  total_unrealized_pnl_aud: "Unrealised P&L · AUD", total_dv01: "DV01",
};
const baseline = strategies.find(s => s.sql === "Legacy" && !s.indexed)!;
const fastest = strategies.reduce((a, b) => a.ms < b.ms ? a : b);
const max = Math.max(...strategies.map(s => s.ms));
const residuals = metrics.filter(m => Number(m.delta) !== 0);
const format = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const timing = (ms: number) => format(ms.toFixed(3)) + " ms";

export function PerformanceLab() {
  const [selected, select] = useState(fastest);
  const [log, setLog] = useState(true);
  const [exceptions, setExceptions] = useState(false);
  const width = (ms: number) => 100 * (log ? Math.log(ms) / Math.log(max) : ms / max);
  return <div className="lab">
    <header className="page-head">
      <div><div className="eyebrow">PostgreSQL · Synthetic trading data</div>
        <h1>End-of-day exposure report</h1>
        <p>Compare four SQL and index combinations for 30 November 2026, then check that the numbers still agree.</p>
      </div>
      <a className="secondary" href={repo + "/README.md"}>Reproduce locally ↗</a>
    </header>
    <div className="lab-grid">
      <section className="bench">
        <div className="bench-head"><h2>Execution time</h2>
          <label><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> Log scale</label>
        </div>
        {strategies.map(s => <button key={s.sql + s.indexed} aria-pressed={s === selected} onClick={() => select(s)}>
          <span>{s.sql} SQL <small>{s.indexed ? "+ 2 indexes" : "· no extra indexes"}</small></span>
          <strong>{timing(s.ms)}</strong>
          <span className="track"><span style={{ width: width(s.ms) + "%" }} /></span>
        </button>)}
        <p>Bars start at {log ? "1 ms" : "0 ms"}. Each time comes from one recorded run. Cache and run order can change the result.</p>
      </section>
      <section className="lab-detail" aria-live="polite">
        <div className="eyebrow">{selected === fastest ? "Fastest recorded run" : "Selected strategy"}</div>
        <h2>{selected.sql} SQL {selected.indexed ? "with indexes" : "without extra indexes"}</h2>
        <strong>{(baseline.ms / selected.ms).toLocaleString("en-AU", { maximumFractionDigits: 1 })}×</strong>
        <span>Baseline time ÷ selected time</span>
        <p>{selected.sql === "Legacy" ? "Keep the original trade-by-trade lookups." : "Pre-aggregate leg counts and latest valuation dates."} {selected.indexed ? "Add indexes for valuations by trade and date, and legs by trade. Together they used 2.548 MB." : "No additional index storage."}</p>
        <div><a href={repo + "/sql/exposure_report" + (selected.sql === "Legacy" ? "" : "_new") + ".sql"}>Read SQL ↗</a>
          {selected.indexed && <a href={repo + "/migrations/rollback.sql"}>Rollback SQL ↗</a>}</div>
      </section>
    </div>
    <section className="bench">
      <div className="bench-head"><h2>Reconciliation</h2>
        <label><input type="checkbox" checked={exceptions} onChange={e => setExceptions(e.target.checked)} /> Only differences ({residuals.length})</label>
      </div>
      <p><strong>{groups * metrics.length} exact matches</strong> across {groups} groups in the saved legacy and rewritten reports. The separate control query rounds after summing all trades. {residuals.length > 0 && "The differences below are consistent with rounding and exceed a zero-cent tolerance."}</p>
      <div className="lab-scroll" tabIndex={0} role="region" aria-label="Grouped amounts compared with independent controls">
        <table><thead><tr><th>Metric</th><th>Sum of groups</th><th>Independent control</th><th>Difference</th></tr></thead>
          <tbody>{(exceptions ? residuals : metrics).map(m => <tr key={m.field}>
            <th scope="row">{labels[m.field]}</th><td>{format(m.grouped)}</td><td>{format(m.independent)}</td>
            <td className={Number(m.delta) ? "residual" : ""}>{Number(m.delta) > 0 ? "+" : ""}{m.delta}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="lab-links"><a href={repo + "/evidence/measurements.md"}>Measurement notes ↗</a><a href={repo + "/sql/control_totals.sql"}>Control query ↗</a><a href={repo + "/scripts/reconcile_outputs.py"}>Comparison script ↗</a></div>
    </section>
  </div>;
}
