"use client";

import { useEffect, useMemo, useState } from "react";
import type { InvestigationRun } from "../src/domain/models";
import { incidents, interviews, opportunities, workflow, type Incident } from "./data";
import { CaseFilm } from "./components/CaseFilm";
import { projectedValue } from "../src/evaluation/value-model";
import { caseState } from "../src/investigation/case-summary";
import { downloadText } from "./components/CaseOverview";
import { Datamart } from "./components/Datamart";
import { BenchmarkReport } from "./components/BenchmarkReport";
import { EngineerBoard } from "./components/EngineerBoard";
import { SqlEngineer } from "./components/SqlEngineer";
import { PlanInspector } from "./components/PlanInspector";
import { PerformanceLab } from "./components/PerformanceLab";
import { ExecutableEvaluation } from "./components/ExecutableEvaluation";
import { ExecutableInvestigation } from "./components/ExecutableInvestigation";
import { ExecutableObservability } from "./components/ExecutableObservability";

type View = "benchmark" | "datamart" | "leaderboard" | "engineer" | "plans" | "lab" | "investigate" | "queue" | "discover" | "diagnose" | "evaluate" | "observe" | "govern" | "value" | "report" | "architecture" | "demo";


const nav: { label: string; view: View; kicker: string }[] = [
  { label: "Investigation workspace", view: "investigate", kicker: "Deploy" },
  { label: "Datamart incidents", view: "datamart", kicker: "Deploy" },
  { label: "Incident queue", view: "queue", kicker: "Deploy" },
  { label: "AI benchmark report", view: "benchmark", kicker: "Deploy" },
  { label: "Engineer leaderboard", view: "leaderboard", kicker: "Deploy" },
  { label: "SQL engineer", view: "engineer", kicker: "Deploy" },
  { label: "SQL plan analyser", view: "plans", kicker: "Deploy" },
  { label: "SQL performance lab", view: "lab", kicker: "Deploy" },
  { label: "Workflow & interviews", view: "discover", kicker: "Discover" },
  { label: "Opportunity matrix", view: "diagnose", kicker: "Diagnose" },
  { label: "Evaluation dashboard", view: "evaluate", kicker: "Evaluate" },
  { label: "Observability & traces", view: "observe", kicker: "Evaluate" },
  { label: "Governance controls", view: "govern", kicker: "Control" },
  { label: "ROI & value", view: "value", kicker: "Prove value" },
  { label: "FDE engagement report", view: "report", kicker: "Engagement" },
  { label: "System boundaries", view: "architecture", kicker: "Architecture" },
  { label: "Demo launcher", view: "demo", kicker: "Portfolio" },
];

function Tag({ children, tone = "slate" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

function Header({ eyebrow, title, text, right }: { eyebrow: string; title: string; text: string; right?: React.ReactNode }) {
  return <header className="page-head"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{text}</p></div>{right}</header>;
}

function Metric({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string }) {
  return <div className={`metric ${tone || ""}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>;
}

function Preview({ incident, open }: { incident: Incident; open: (i: Incident) => void }) {
  return <>
    <Header eyebrow="Read-only preview" title={incident.title} text={incident.description}
      right={<select aria-label="Select incident" className="select" value={incident.id}
        onChange={event => open(incidents.find(item => item.id === event.target.value)!)}>
        {incidents.map(item => <option key={item.id}>{item.id}</option>)}
      </select>} />
    <section className="main-panel">
      <div className="evidence-list">{incident.evidence.map(item => <article key={item.id}>
        <div className="evidence-icon">{item.kind[0]}</div>
        <div><Tag>{item.id}</Tag><h3>{item.title}</h3><p>{item.detail}</p><small>{item.source}</small></div>
      </article>)}</div>
      <div className="approval"><p>{incident.guardrail}</p>
        <button className="secondary" onClick={() => open(incidents[0])}>Open executable FX case →</button>
      </div>
    </section>
  </>;
}

const executableIds = new Set(["HVB-2847", "HVB-2829", "HVB-2822"]);
type Snapshot = InvestigationRun | null | "unavailable";
function useExecutableRuns() {
  const [runs, setRuns] = useState<Record<string, Snapshot>>({});
  useEffect(() => {
    const controller = new AbortController();
    async function load(id: string) {
      let snapshot: Snapshot;
      try {
        const response = await fetch("/api/investigations?incidentId=" + id, { signal: controller.signal });
        if (!response.ok) throw new Error();
        snapshot = (await response.json() as { run: InvestigationRun | null }).run;
      } catch { snapshot = "unavailable"; }
      if (!controller.signal.aborted) setRuns(current => ({ ...current, [id]: snapshot }));
    }
    executableIds.forEach(load);
    return () => controller.abort();
  }, []);
  return runs;
}
function runState(id: string, run: Snapshot | undefined) {
  if (!executableIds.has(id)) return { label: "Preview", tone: "slate" };
  if (run === undefined) return { label: "Loading", tone: "slate" };
  if (run === "unavailable") return { label: "Unavailable", tone: "red" };
  return caseState(run);
}

function Queue({ open }: { open: (i: Incident) => void }) { const runs = useExecutableRuns(); const [severity, setSeverity] = useState("All");
  const [area, setArea] = useState("All");
  const shown = incidents.filter(i => (severity === "All" || i.severity === severity) && (area === "All" || i.area === area));
  const loaded = Object.values(runs);
  const awaiting = loaded.length !== executableIds.size || loaded.includes("unavailable") ? "—"
    : loaded.filter(run => run && run !== "unavailable" && run.status === "completed" && !run.approval).length;
  function exportQueue() {
    const lines = shown.map(i => [i.id, i.title, i.report, i.severity, runState(i.id, runs[i.id]).label, i.owner].join(" | "));
    downloadText("incident-queue.txt", ["Synthetic incident queue · " + new Date().toISOString(), "ID | Incident | Report | Severity | State | Owner", ...lines].join("\n"));
  }
  return <><Header eyebrow="Stage 3 · Deploy" title="Incident queue" text="Three executable cases and two clearly labelled previews across risk, finance, operations, and regulatory reporting." right={<button className="secondary" disabled={loaded.length !== executableIds.size || !shown.length} onClick={exportQueue}>Export queue</button>} /><div className="metric-grid"><Metric label="Executable cases" value="3" note="persisted shared workflow" /><Metric label="Critical" value="1" note="fail-closed escalation" tone="redline" /><Metric label="Awaiting decision" value={String(awaiting)} note="actual persisted state" /><Metric label="Preview only" value="2" note="not measured" /></div><section className="table-card"><div className="table-toolbar"><strong>{shown.length} cases</strong><div>
    <select aria-label="Filter by area" value={area} onChange={e => setArea(e.target.value)}><option value="All">All areas</option>{[...new Set(incidents.map(i => i.area))].map(a => <option key={a}>{a}</option>)}</select>
    <select aria-label="Filter by severity" value={severity} onChange={e => setSeverity(e.target.value)}><option value="All">All severities</option>{["Critical","High","Medium"].map(a => <option key={a}>{a}</option>)}</select>
  </div></div><table><thead><tr><th>Incident</th><th>Report / area</th><th>Severity</th><th>Execution</th><th>Owner</th><th>Age</th><th></th></tr></thead><tbody>{!shown.length && <tr><td colSpan={7}>No cases match these filters.</td></tr>}{shown.map(i => { const state = runState(i.id, runs[i.id]); return <tr key={i.id}><td><button className="text-button" onClick={() => open(i)}><strong>{i.id}</strong><span>{i.title}</span></button></td><td><strong>{i.report}</strong><span>{i.area}</span></td><td><Tag tone={i.severity === "Critical" ? "red" : i.severity === "High" ? "amber" : "blue"}>{i.severity}</Tag></td><td><Tag tone={state.tone}>{state.label}</Tag></td><td>{i.owner}</td><td>{i.age}</td><td><button className="arrow" aria-label={"Open " + i.id} onClick={() => open(i)}>→</button></td></tr>; })}</tbody></table></section></>; }

function Discover() { return <><Header eyebrow="Stage 1 · Discover" title="How reporting actually works" text="The engagement begins with the operating process, incentives, handoffs, and conflicting stakeholder accounts." /><div className="section-label"><span>CURRENT-STATE WORKFLOW MAP</span><small>Median daily manual effort shown per stage</small></div><div className="workflow-map">{workflow.map(([n,name,team,out,det,judge,time]) => <article key={n}><div className="flow-num">{n}</div><div><h3>{name}</h3><span>{team}</span></div><dl><dt>Output</dt><dd>{out}</dd><dt>Deterministic</dt><dd>{det}</dd><dt>Judgment point</dt><dd>{judge}</dd></dl><strong>{time}</strong></article>)}</div><div className="section-label interviews-title"><span>STAKEHOLDER INTERVIEW FINDINGS</span><small>Conflicts are signals to investigate—not average away</small></div><div className="interview-grid">{interviews.map(([name,role,quote,conflict]) => <article key={name}><div className="avatar">{name.split(" ").map(s => s[0]).join("")}</div><div><h3>{name}</h3><span>{role}</span><blockquote>“{quote}”</blockquote><p><b>Conflict:</b> {conflict}</p></div></article>)}</div></>; }

function Diagnose() { return <><Header eyebrow="Stage 2 · Diagnose" title="AI opportunity matrix" text="Automation choices are based on workflow characteristics, not the desire to place a model everywhere." /><div className="matrix-layout"><section className="opportunity-chart"><div className="chart-axis y">Business value →</div><div className="quadrant q1"><span>Assist with controls</span></div><div className="quadrant q2"><span>Prioritise</span></div><div className="quadrant q3"><span>Defer</span></div><div className="quadrant q4"><span>Deterministic first</span></div>{opportunities.map((o,i) => <button className={`plot p${i+1}`} key={String(o[0])} title={String(o[0])}>{i+1}</button>)}<div className="chart-axis x">Implementation readiness →</div></section><section className="decision-legend"><h3>Decision boundaries</h3>{opportunities.map((o,i) => <div key={String(o[0])}><i>{i+1}</i><div><strong>{o[0]}</strong><Tag tone={String(o[1]).includes("AI") ? "violet" : String(o[1]).includes("Deterministic") ? "green" : String(o[1]).includes("Human") ? "amber" : "slate"}>{o[1]}</Tag><p>{o[3]}</p></div><b>{o[2]}</b></div>)}</section></div></>; }

function Govern() { return <><Header eyebrow="Security & governance" title="Guardrails are part of the product" text="Policies constrain inputs, evidence, model outputs, permissions, actions, cost, and retention." /><div className="govern-grid">{[["Access control","Role-based permissions","Support analysts cannot edit policy or evaluation records.","Enforced"],["Output safety","Strict schema validation","Invalid fields and uncited claims stop the workflow.","Enforced"],["Agent limits","Maximum 12 steps","Timeout 30s · retry limit 2 · idempotency key required.","Enforced"],["Data boundary","No production mutation","Trade, market-data, and configuration writes do not exist.","Hard boundary"],["Retrieval trust","Injection-resistant ingestion","Documents are treated as evidence, not executable instructions.","Enforced"],["Privacy","Synthetic data + redaction","Secrets and sensitive values are removed before logs or providers.","Enforced"],["Retention","30-day trace default","Configurable by environment; approvals retained for audit.","Configured"],["Cost control","Per-run budget","Requests stop before provider and step budgets are exceeded.","Enforced"]].map(([a,b,c,d]) => <article key={a}><div><span>{a}</span><Tag tone="green">{d}</Tag></div><h3>{b}</h3><p>{c}</p></article>)}</div><section className="threat-table"><h3>Threat model snapshot</h3>{[["Malicious runbook content","High","Trust metadata, instruction stripping, citations"],["Hallucinated root cause","High","Closed evidence set, schema validation, confidence gate"],["Unauthorised operational action","Critical","RBAC + absent mutation tools + explicit approval"],["Poisoned incident history","High","Source provenance, recency and conflict checks"],["Model provider outage","Medium","Mock/local fallback and deterministic evidence remains available"],["Incomplete audit trail","High","Append-only events and idempotent execution"]].map(r => <div key={r[0]}><strong>{r[0]}</strong><Tag tone={r[1] === "Critical" ? "red" : r[1] === "High" ? "amber" : "blue"}>{r[1]}</Tag><span>{r[2]}</span></div>)}</section></>; }

function Value() {
  const [volume, setVolume] = useState(180);
  const [minutes, setMinutes] = useState(74);
  const [rate, setRate] = useState(92);
  const { hours, gross, adjustment, realised, cost, net } = projectedValue(volume, minutes, rate);
  const money = (amount: number) => amount.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
  const bridge = [
    ["Gross capacity", gross], ["Realisation adjustment", adjustment],
    ["Operating cost", -cost], ["Net annual value", net],
  ] as const;
  return <>
    <Header eyebrow="Stage 5 · Prove value" title="Annual value estimate" text="Explore a synthetic support workload. All values are illustrative and expressed in AUD." />
    <div className="value-grid" aria-live="polite">
      <Metric label="Baseline" value="126m" note="assumed per incident" />
      <Metric label="Assisted" value={126 - minutes + "m"} note="modelled per incident" />
      <Metric label="Hours released" value={hours.toLocaleString("en-AU")} note="annual projection" />
      <Metric label="Capacity value" value={money(realised)} note="65% realised" />
      <Metric label="Operating cost" value={money(cost)} note="annual assumption" />
      <Metric label="Net value" value={money(net)} note="annual projection" tone={net < 0 ? "redline" : "greenline"} />
    </div>
    <div className="roi-layout">
      <section className="roi-card">
        <div><h3>Editable assumptions</h3><button className="secondary" onClick={() => { setVolume(180); setMinutes(74); setRate(92); }}>Reset</button></div>
        <label>Incidents per month <output>{volume}</output><input type="range" min="80" max="320" value={volume} onChange={e => setVolume(+e.target.value)} /></label>
        <label>Minutes saved per incident <output>{minutes}</output><input type="range" min="20" max="110" value={minutes} onChange={e => setMinutes(+e.target.value)} /></label>
        <label>Loaded analyst cost / hour <output>{money(rate)}</output><input type="range" min="60" max="140" value={rate} onChange={e => setRate(+e.target.value)} /></label>
        <p>The model counts 65% of released capacity as value. Actual cash savings depend on how the team uses that time.</p>
      </section>
      <section className="waterfall"><h3>Annual value bridge · AUD</h3>
        {bridge.map(([label, value]) => <div key={label}><span>{label}</span>
          <i><b className={value < 0 ? "negative" : ""} style={{ width: Math.abs(value) / Math.max(gross, cost) * 100 + "%" }} /></i>
          <strong>{money(value)}</strong></div>)}
      </section>
    </div>
  </>;
}

function Report() { return <><Header eyebrow="Engagement overview" title="HarbourView reporting resilience" text="A six-week FDE engagement turning fragmented exception handling into a controlled, evidence-backed workflow." right={<button className="secondary" onClick={() => window.print()}>Print brief</button>} /><div className="report-hero"><div><span>EXECUTIVE FINDING</span><h2>The constraint is not access to more AI. It is the cost of assembling trustworthy evidence across handoffs.</h2><p>The proposed workbench shortens evidence gathering and communication while preserving accountable operational decisions.</p></div><div className="phase-list">{[["01","Discover","Map the real process and reconcile stakeholder conflict"],["02","Diagnose","Prioritise deterministic controls and bounded AI assistance"],["03","Deploy","Pilot five report exception classes in shadow mode"],["04","Evaluate","Gate release on quality, safety, and escalation metrics"],["05","Adopt","Train analysts, measure acceptance, expand by evidence"]].map(x => <div key={x[0]}><i>{x[0]}</i><div><strong>{x[1]}</strong><span>{x[2]}</span></div></div>)}</div></div><div className="report-columns"><section><span>WHAT CHANGES</span><h3>From manual search to a governed case file</h3><ul><li>Control results arrive before model synthesis</li><li>Every proposed cause is linked to evidence</li><li>Contradictions reduce confidence visibly</li><li>Approvals and rejections become evaluation data</li></ul></section><section><span>WHAT DOES NOT CHANGE</span><h3>Humans remain accountable</h3><ul><li>Production reruns require authorised approval</li><li>Trade and market-data repair stays outside the agent</li><li>Critical incidents follow the incident-command process</li><li>Business owners accept materiality and release decisions</li></ul></section><section><span>ADOPTION STRATEGY</span><h3>Shadow, assist, then scale</h3><ul><li>Weeks 1–2: observe and benchmark only</li><li>Weeks 3–4: analyst-assist with full review</li><li>Weeks 5–6: controlled pilot by incident class</li><li>Scale only after safety gates stay green</li></ul></section></div></>; }

function Architecture() { return <><Header eyebrow="Architecture" title="Explicit system boundaries" text="The workflow is inspectable end to end; no unconstrained agent framework hides operational decisions." /><div className="arch"><div className="arch-personas"><span>USERS</span>{["Support Analyst","FDE / Engineer","Executive Sponsor"].map(x => <b key={x}>{x}</b>)}</div><div className="arch-arrow">↓</div><div className="arch-layer"><span>WORKBENCH</span>{["Incident experience","Opportunity & evaluation","Governance & value"].map(x => <b key={x}>{x}</b>)}</div><div className="arch-arrow">↓</div><div className="arch-split"><section><span>DETERMINISTIC SERVICES</span>{["Validation","Reconciliation","Thresholds","Permissions","State machine"].map(x => <b key={x}>{x}</b>)}</section><section className="retrieval"><span>RETRIEVAL</span>{["Runbooks","Incident history","Change records"].map(x => <b key={x}>{x}</b>)}</section><section className="ai"><span>BOUNDED AI</span>{["Evidence synthesis","Cause ranking","Summary drafting"].map(x => <b key={x}>{x}</b>)}</section></div><div className="arch-arrow">↓</div><div className="arch-layer dark"><span>CONTROL PLANE</span>{["Approval gates","Audit events","Traces","Evaluation harness"].map(x => <b key={x}>{x}</b>)}</div><div className="no-write">⊘ No production write path exists in the demonstration</div></div></>; }

type DemoTourStep = { eyebrow: string; title: string; body: string; label: string; incidentId?: string; tone: "green" | "amber" | "red" | "blue" };
const demoTourSteps: DemoTourStep[] = [
  { eyebrow: "01 · FRAME THE DEMO", title: "A controlled workflow for high-consequence exceptions", body: "This is a synthetic HarbourView Bank scenario. Deterministic controls establish what is true, bounded AI drafts a cited explanation, and an authorised human owns the disposition.", label: "Set the boundary", tone: "blue" },
  { eyebrow: "02 · FLAGSHIP RECOVERY", title: "HVB-2847 · Diagnose, approve, simulate, validate", body: "The workflow exposes a stale USD/JPY timestamp, quantifies affected exposure, validates a cited recommendation, gates one allow-listed synthetic refresh and risk rerun, then lets deterministic post-action controls—not AI—decide resolution.", label: "Deterministic controls first", incidentId: "HVB-2847", tone: "green" },
  { eyebrow: "03 · EXPLAIN", title: "HVB-2829 · Do not turn a threshold into an error", body: "The synthetic crude move reconciles to sensitivity, carry, and new trades. The bounded recommendation is explanation and Product Control review—not remediation.", label: "Bounded AI, grounded in facts", incidentId: "HVB-2829", tone: "amber" },
  { eyebrow: "04 · CONTROLLED RECOVERY", title: "HVB-2822 · Fail closed, gather evidence, recover safely", body: "The first pass refuses to guess. Additional manifest, transfer, mapping, configuration, and volume evidence establishes upstream non-delivery. A human then approves one scoped synthetic recovery, followed by downstream validation and closure.", label: "Human approval is the gate", incidentId: "HVB-2822", tone: "red" },
  { eyebrow: "05 · CLOSE", title: "Evidence-backed assistance, accountable decisions", body: "The takeaway for this synthetic demo: automate repeatable controls, constrain AI to cited synthesis, and preserve the human decision at the point of operational consequence.", label: "Synthetic demo · no production connectivity", tone: "blue" },
];

function Demo({ launch }: { launch: (i: Incident) => void }) {
  const runs = useExecutableRuns();
  const [tourStarted, setTourStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [remaining, setRemaining] = useState(300);
  const current = demoTourSteps[step];
  useEffect(() => {
    if (!tourStarted || remaining <= 0) return;
    const timer = window.setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [tourStarted, remaining]);
  const startTour = () => { setTourStarted(true); setStep(0); setRemaining(300); };
  const resetTour = () => { setTourStarted(false); setStep(0); setRemaining(300); };
  const goToCase = () => { const selected = incidents.find(i => i.id === current.incidentId); if (selected) launch(selected); };
  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");
  return <>
    <Header eyebrow="Portfolio demo" title="Five-minute stakeholder tour" text="A presenter-led path through three synthetic outcomes: diagnose, explain, and fail closed." right={<div className="head-actions"><Tag tone="blue">Synthetic only</Tag>{tourStarted ? <button className="secondary" onClick={resetTour}>Exit tour</button> : <button className="primary" onClick={startTour}>Start one-click tour →</button>}</div>} />
    {tourStarted ? <section className="demo-tour" aria-label="Five-minute stakeholder demo tour">
      <div className="demo-tour-top"><div><span className="tour-kicker">STAKEHOLDER DEMO MODE</span><strong>{minutes}:{seconds}</strong><small>remaining · presenter-controlled</small></div><div className="tour-progress">{demoTourSteps.map((item, index) => <button key={item.title} aria-label={`Go to tour step ${index + 1}`} className={index === step ? "active" : index < step ? "visited" : ""} onClick={() => setStep(index)}>{index + 1}</button>)}</div></div>
      <div className="demo-tour-body"><div className={`tour-marker tone-${current.tone}`}>{current.incidentId || "HV"}</div><div><span className="eyebrow">{current.eyebrow}</span><h2>{current.title}</h2><p>{current.body}</p><div className="tour-boundaries"><div><Tag tone="green">Deterministic</Tag><span>Facts, thresholds, and control state are computed in code.</span></div><div><Tag tone="violet">Bounded AI</Tag><span>Drafts stay inside the trusted evidence set and cite their sources.</span></div><div><Tag tone="amber">Human approval</Tag><span>No operational disposition is recorded without an authorised analyst.</span></div></div></div></div>
      <div className="demo-tour-actions">{current.incidentId && <button className="secondary" onClick={goToCase}>Open {current.incidentId} in Workbench ↗</button>}<div><button className="secondary" disabled={step === 0} onClick={() => setStep(value => value - 1)}>Back</button>{step < demoTourSteps.length - 1 ? <button className="primary" onClick={() => setStep(value => value + 1)}>Next: {demoTourSteps[step + 1].label} →</button> : <button className="primary" onClick={startTour}>Restart tour ↻</button>}</div></div>
    </section> : <><div className="demo-launch-card"><div><span className="tour-kicker">READY FOR STAKEHOLDER CONVERSATION</span><h2>Show the operating model in five minutes.</h2><p>Use the guided tour to make the control boundary legible before opening any individual case. It is deliberately short, synthetic, and presenter-controlled.</p></div><div className="demo-launch-steps">{demoTourSteps.slice(1, 4).map((item, index) => <div key={item.title}><i>0{index + 1}</i><span>{item.incidentId}</span><strong>{item.title.split(" · ")[1]}</strong></div>)}</div></div><div className="scenario-grid">{incidents.map((i,idx) => { const state = runState(i.id, runs[i.id]); return <article key={i.id}><div className="scenario-top"><i>0{idx+1}</i><Tag tone={state.tone}>{state.label}</Tag></div><h2>{i.title}</h2><p>{i.description}</p><div><span>Key judgment</span><strong>{i.guardrail}</strong></div><button className="primary" onClick={() => launch(i)}>{executableIds.has(i.id) ? "Launch executable scenario →" : "Inspect preview →"}</button></article>; })}</div><div className="demo-script"><span>DEMO HANDOFF</span><p>Start the tour for the concise story. Open any case when a stakeholder wants to inspect evidence, approval scope, or the persisted audit trail.</p></div></>}
  </>;
}

export default function Home() {
  const [view, setView] = useState<View>("investigate"); const [incident, setIncident] = useState(incidents[0]);
  useEffect(() => {
    function syncView() {
      const hash = window.location.hash.slice(1);
      const target = nav.find(item => item.view === hash);
      if (target) setView(target.view);
      else if (!hash) setView("investigate");
    }
    syncView();
    window.addEventListener("hashchange", syncView);
    return () => window.removeEventListener("hashchange", syncView);
  }, []);
  const grouped = useMemo(() => nav.reduce<Record<string, typeof nav>>((a,n) => ((a[n.kicker] ||= []).push(n), a), {}), []);
  const open = (i: Incident) => { setIncident(i); navigate("investigate"); };
  function navigate(next: View) {
    window.location.hash = next;
    setView(next);
    window.scrollTo(0, 0);
  }
  return <div className="app-shell"><aside className="sidebar"><div className="brand"><div>HV</div><span><strong>Murex FDE</strong><small>WORKBENCH</small></span></div><div className="bank"><span>FICTIONAL CLIENT</span><strong>HarbourView Bank</strong><small>Capital Markets · Sydney</small></div><select aria-label="Navigate workbench" className="mobile-nav" value={view} onChange={e => navigate(e.target.value as View)}>
    {nav.map(n => <option key={n.view} value={n.view}>{n.label}</option>)}
  </select><nav>{Object.entries(grouped).map(([group,items]) => <div key={group}><span>{group}</span>{items.map(n => <button key={n.view} className={view === n.view ? "active" : ""} aria-current={view === n.view ? "page" : undefined} onClick={() => navigate(n.view)}><i>{({benchmark:"▥",datamart:"▦",leaderboard:"▤",engineer:"◇",plans:"⌕",lab:"▥",investigate:"⌁",queue:"≡",discover:"⌘",diagnose:"◫",evaluate:"✓",observe:"⌁",govern:"◇",value:"↗",report:"▤",architecture:"⌗",demo:"▷"} as Record<View,string>)[n.view]}</i>{n.label}</button>)}</div>)}</nav><div className="sidebar-foot"><span>DEMO ENVIRONMENT</span><div><i></i> Mock incident AI · Local data</div><small>No production connectivity</small></div></aside><main><div className="topbar"><div className="breadcrumb"><span>HarbourView Bank</span><b>/</b><strong>{nav.find(n => n.view === view)?.label}</strong></div><div className="top-actions"><CaseFilm /><a className="source-link" href="https://github.com/TheKhozaChain/Murex_FDE" target="_blank" rel="noreferrer">View source ↗</a><button className="tour-link" onClick={() => navigate("demo")}>Guided tour →</button><div className="user">SL</div></div></div><div className="page">
    {view === "investigate" && (executableIds.has(incident.id) ? <ExecutableInvestigation key={incident.id} incident={incident} selectIncident={setIncident} /> : <Preview incident={incident} open={open} />)}
    <div hidden={view !== "datamart"}><Datamart /></div>
    {view === "benchmark" && <BenchmarkReport />}
    {view === "leaderboard" && <EngineerBoard />}
    {view === "engineer" && <SqlEngineer />}
    {view === "plans" && <PlanInspector />}
    {view === "lab" && <PerformanceLab />}
    {view === "queue" && <Queue open={open} />}{view === "discover" && <Discover />}{view === "diagnose" && <Diagnose />}{view === "evaluate" && <ExecutableEvaluation />}{view === "observe" && <ExecutableObservability />}{view === "govern" && <Govern />}{view === "value" && <Value />}{view === "report" && <Report />}{view === "architecture" && <Architecture />}{view === "demo" && <Demo launch={open} />}
  </div><footer><span>Independent educational simulation · All data and workflows are fictional</span><span>Murex is a trademark of its respective owner · Not affiliated with or endorsed by Murex</span></footer></main></div>;
}
