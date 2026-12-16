"use client";
import {useState} from "react";
import {advance, cases, clock, deadline, forecast, handover, inspect, money, permitted, start,
  type Action, type CaseId, type State} from "../../src/datamart/engine";
import {downloadText} from "./CaseOverview";

const labels:Record<Action,string>={approve:"Approve recovery",reject:"Reject",execute:"Run recovery",rollback:"Roll back",release:"Release simulation",wait:"Wait 5 min"};
const amount=(n:number|null)=>n===null?"Missing":money(n);

export function Datamart(){
  const [selected,select]=useState<CaseId>("DM-501");
  const [runs,setRuns]=useState<Partial<Record<CaseId,State>>>({});
  const [reason,setReason]=useState("");
  const s=runs[selected]??start(selected);
  const result=inspect(s.source,s.mart);
  const before=inspect(s.source,s.original);
  const actions=permitted(s);
  const eta=forecast(s);
  const margin=eta===null?null:deadline-eta;
  const verified=result.clean;
  const stopped=!actions.length && !verified;
  const owner=result.valid?"Datamart Support":"Upstream Operations";
  const status=s.phase==="Released"?"Released":verified?"Awaiting release":"Report held";
  const scope=before.books[0];
  const steps=[
    ["Trade extract",result.valid?"Complete":"Incomplete"],
    ["Mart load",!result.valid?"Quarantined":verified?"Rebuilt":before.breaks.some(b=>b.issue==="Missing")?"Interrupted":"Loaded"],
    ["Reconciliation",!result.valid?"Blocked":verified?"Passed":"Failed"],
    ["Risk report",status],
  ];
  function decide(action:Action){
    const decision=["approve","reject","rollback"].includes(action)?{action,reason:reason.trim()}:{action};
    const next=advance(s,decision);
    setRuns({...runs,[selected]:next});
    setReason("");
  }
  return <div className="dm">
    <header className="page-head"><div><div className="eyebrow">V5 · Overnight operations</div>
      <h1>Datamart incident engineer</h1>
      <p>HarbourView Bank · 30 Nov 2026 close · Simulated Sydney morning shift</p></div>
      <button className="secondary" onClick={()=>downloadText(selected+"-handover.json",JSON.stringify(handover(s),null,2))}>Download handover ↓</button>
    </header>
    <div className="dm-picker"><label>Incident <select value={selected} onChange={e=>{select(e.target.value as CaseId);setReason("")}}>
      {cases.map(([id,title])=><option key={id} value={id}>{id} · {title}</option>)}</select></label>
      <span>Six synthetic incidents · Changes last until reload</span>
      <button className="secondary" onClick={()=>{setRuns({...runs,[selected]:start(selected)});setReason("")}}>Reset case</button></div>
    <section className="dm-banner" aria-live="polite">
      <div><span>Risk report · {clock(s.minute)}</span><b>{status}</b><small>{s.phase} · {owner}</small></div>
      <div><span>Trades loaded</span><b>{s.mart.length} / {result.expectedCount}</b><small>{result.valid?result.breaks.length+" trade exceptions":"Extract incomplete"}</small></div>
      <div><span>Net MTM variance</span><b>{money(result.actualTotal-result.expectedTotal)}</b><small>Against AUD close control</small></div>
      <div><span>{s.phase==="Released"?"Released":"Projected release"} · SLA 07:00</span><b>{eta===null?"On hold":clock(eta)}</b>
        <small className={margin!==null && margin<0?"late":""}>{margin===null?"Escalation required":Math.abs(margin)+(margin<0?" min late · notify owner":" min to spare")}</small></div>
    </section>
    <ol className="dm-flow">{steps.map(([title,value],i)=><li key={title}><span>0{i+1} &nbsp; {title}</span>
      <strong className={["Complete","Rebuilt","Passed","Released","Loaded"].includes(value)?"good":"hold"}>{value}</strong></li>)}</ol>
    <div className="dm-columns">
      <section className="dm-card">
        <div className="eyebrow">Automated investigation</div><h2>{before.cause}</h2>
        <p>{before.canRepair?<>Replace only the <b>{scope}</b> partition from the verified close snapshot. Preserve the other book, compare every trade and roll back on any discrepancy.</>:
          "Request the missing 15 trades from Upstream Operations. Keep the partial snapshot quarantined and block the downstream report."}</p>
        <div className="dm-callout" aria-live="polite">
          <b>{s.phase}</b>
          <p>{s.phase==="Review"?"Review the exceptions and record your reason before approving a simulated repair.":
            s.phase==="Approved"?"The scope is approved. Run the repair to replace the affected rows.":
            s.phase==="Verified"?"All six checks passed. Release the simulation or give a reason to restore the original rows.":
            s.phase==="Released"?"Simulated report released. Download the shift handover.":
            s.phase==="Rolled back"?"Original rows restored. Hold publication and escalate to Datamart Support.":
            s.phase==="Rejected"?"No data changed. Refer the case to Datamart Support.":"The source failed its manifest check. Local repair is blocked."}</p>
          {s.attempt && !s.attempt.clean && <p><b>Failed repair</b> · {s.attempt.breaks[0]?.id} · {money(s.attempt.actualTotal-s.attempt.expectedTotal)} variance detected before rollback.</p>}
          {margin!==null && margin<0 && <p className="hold">SLA breach {s.phase==="Released"?"recorded":"forecast"}. Notify the reporting owner. All controls still apply.</p>}
          {actions.some(a=>["approve","reject","rollback"].includes(a)) && <label>Decision reason
            <input value={reason} maxLength={180} onChange={e=>setReason(e.target.value)} placeholder={verified?"Required only for rollback":"Why approve or reject this repair?"}/></label>}
          <div className="dm-actions">{actions.map((a,i)=><button key={a} className={i===0?"primary":"secondary"}
            disabled={["approve","reject","rollback"].includes(a)&&!reason.trim()} onClick={()=>decide(a)}>{labels[a]}</button>)}</div>
          {stopped && <small>Next owner · {owner}</small>}
        </div>
        <small>Estimated duration · 2 min approval, 8 min rebuild and checks, 2 min release. All actions use local simulation data.</small>
      </section>
      <section className="dm-card">
        <div className="eyebrow">Release controls</div><h2>{result.checks.filter(c=>c.pass).length} of 6 checks passed</h2>
        <table><thead><tr><th>Control</th><th>Before</th><th>Now</th></tr></thead><tbody>
          {result.checks.map((c,i)=><tr key={c.label}><td>{c.label}<small>{c.detail}</small></td>
            {[before.checks[i],c].map((v,j)=><td key={j} className={v.pass?"good":"hold"}>{v.pass?"Pass":"Hold"}</td>)}</tr>)}</tbody></table>
        <p>Expected {money(result.expectedTotal)} · Loaded {money(result.actualTotal)}</p>
      </section>
    </div>
    <section className="dm-card">
      <details key={selected}><summary>Original trade exceptions · {before.valid?before.breaks.length:"Source incomplete"}</summary>
      {before.valid?<div className="dm-scroll"><table><thead><tr><th>Trade ID</th><th>Book</th><th>Issue</th><th>Expected MTM</th><th>Loaded MTM</th></tr></thead>
        <tbody>{before.breaks.map(b=><tr key={b.id}><td>{b.id}</td><td>{b.book}</td><td>{b.issue}</td><td>{amount(b.expected)}</td><td>{amount(b.actual)}</td></tr>)}</tbody></table></div>:
      <p>The partial extract contains {s.source.length} rows. Keyed reconciliation requires the full manifest.</p>}</details>
    </section>
    <section className="dm-card"><div className="eyebrow">Shift timeline · 1 Dec 2026 · Sydney</div>
      {s.log.map((entry,i)=><div className="dm-log" key={i}><time>{entry.time}</time><b>{entry.event}</b><span>{entry.detail}</span></div>)}
    </section>
  </div>;
}
