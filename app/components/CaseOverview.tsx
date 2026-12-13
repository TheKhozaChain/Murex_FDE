import type { Incident } from "../data";
import type { InvestigationRun } from "../../src/domain/models";
import { caseState, handover } from "../../src/investigation/case-summary";

export function downloadText(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function CaseOverview({ incident, run, openEvidence }: {
  incident: Incident;
  run: InvestigationRun | null;
  openEvidence: (id: string) => void;
}) {
  const state = caseState(run);
  const checks = run?.remediation?.validation;
  const exposure = run?.toolExecutions.find(t => t.toolName === "exposure.calculate")?.derivedFacts;
  const age = run?.toolExecutions.find(t => t.toolName === "market_data.freshness")?.derivedFacts.ageAtThresholdMinutes;
  const fx = incident.id === "HVB-2847";
  const pnl = incident.id === "HVB-2829";
  const headline = checks ? checks.filter(c => c.passed).length + " / " + checks.length
    : fx ? "+18.4%" : pnl ? "AUD 6.1m" : "13 / 14";
  const detail = checks ? "Controls passed" : fx ? "FX delta" : pnl ? "P&L movement" : "Segments received";
  const next = run?.remediation?.resolution.detail ??
    (run?.approval?.decision === "rejected" ? "The reviewer rejected this proposal. No action was taken."
    : run?.status === "failed_closed" ? "Policy blocked recovery. Review the evidence gaps before making a decision."
    : run?.approval ? pnl ? "Explanation approved. No technical recovery is permitted." : "Approved for one simulated recovery. Execution is still pending."
    : pnl ? "Product Control must review the explanation. No recovery is available."
    : fx ? "Daily Market Risk distribution is on hold." : "The Liquidity Coverage Pack is blocked.");
  return <section className="case-overview" aria-label="Case overview">
    <div className="case-signal">
      <div><span className="eyebrow">{incident.id} · {incident.severity} severity · {incident.businessDate}</span>
        <h2>{incident.title}</h2><p>{incident.description}</p>
        <div className="case-status" aria-live="polite"><span className={"tag tag-" + state.tone}>{state.label}</span>{next}</div>
      </div>
      <div className="case-number"><strong>{headline}</strong>{detail}</div>
    </div>
    {exposure && typeof age === "number" && <div className="fx-findings" aria-label="Original FX evidence">
      <button onClick={() => openEvidence("EV-MD-FRESHNESS")}><span>Original USD/JPY timestamp</span><strong>{age / 60} h before cutoff ↗</strong></button>
      <button onClick={() => openEvidence("EV-AFFECTED-EXPOSURE")}><span>Affected exposure</span><strong>AUD {(Number(exposure.affectedExposureAud) / 1e6).toFixed(1)}m ↗</strong></button>
      <button onClick={() => openEvidence("EV-RECONCILIATION")}><span>USD/JPY share of move</span><strong>{Number(exposure.concentrationPercent)}% ↗</strong>
        <span className="track"><span style={{ width: Number(exposure.concentrationPercent) + "%" }} /></span>
      </button>
    </div>}
    <div className="case-footer"><span>{incident.owner} · {incident.report} · Synthetic data only</span>
      {run && <button className="secondary" onClick={() => downloadText(run.incidentId + "-" + run.id.slice(0, 8) + ".txt", handover(run))}>Download handover ↓</button>}
    </div>
  </section>;
}
