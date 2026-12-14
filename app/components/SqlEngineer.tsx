"use client";

import { useEffect, useRef, useState } from "react";
import portfolio from "../../data/engineer-portfolio.json";
import aud from "../../data/engineer-aud.json";
import templates from "../../data/engineer-sql.json";
import { consult, decide, investigate, labels, metrics, recommend, type Candidate, type Investigation } from "../../src/sql/engineer";
import type { LocalModel } from "../../src/sql/review";
import { downloadText } from "./CaseOverview";

const fmt=(n:number)=>n.toLocaleString("en-AU",{maximumFractionDigits:3});
const choices={"Full portfolio":portfolio,"AUD only":aud};
const format=(value:unknown)=>JSON.stringify(value,null,2);

function Script({title,sql}:{title:string;sql:string}) {
  return <details><summary>{title}</summary><pre>{sql}</pre></details>;
}

function Review({report,id,source,model}:{report:Investigation;id:Candidate;source:string;model:string}) {
  const [requested,setRequested]=useState(false);
  const [note,setNote]=useState("");
  const [decision,setDecision]=useState<ReturnType<typeof decide>>();
  const proposal=recommend(report,id);
  const selected=report.results.find(r=>r.id===id)!;
  const status=decision?.action==="approve"?"Approved for staging simulation":decision?"Rejected":!proposal.eligible?"Hold":requested?"Awaiting human approval":"Ready for review";
  const packet={source,report,model,proposal,status,decision:decision??null,simulation:true};
  return <>
    <section>
      <h2>Reconciliation <small>{report.groups} groups × 7 measures</small></h2>
      <p>{report.comparisons-selected.mismatches} of {report.comparisons} values match the original. Independent totals use zero tolerance.</p>
      <div className="eng-scroll"><table>
        <thead><tr><th>Measure</th><th>Sum of groups</th><th>Independent</th><th>Difference</th></tr></thead>
        <tbody>{metrics.map((name,i)=><tr key={name}><th>{name}</th><td>{selected.sums[i]}</td><td>{report.totals[i]}</td>
          <td className={selected.differences[i]!=="0.00"?"eng-warn":""}>{selected.differences[i]}</td></tr>)}</tbody>
      </table></div>
    </section>
    <section>
      <h2>{labels[id]} <small>{fmt(proposal.ratio)}× baseline speed</small></h2>
      <div className="pg-pair">{[proposal.rollout,proposal.recovery].map((steps,i)=><div key={i}>
        <strong>{i?"Rollback":"Staging plan"}</strong><ol>{steps.map(step=><li key={step}>{step}</li>)}</ol>
      </div>)}</div>
      {proposal.rollback && <><p>Index removal {report.rollbackVerified?"verified":"unverified"} in the isolated test. Concurrent locking was not tested.</p>
        <Script title="Rollback SQL" sql={proposal.rollback}/></>}
      <Script title="Original report to restore" sql={proposal.restore}/>
    </section>
    <section className={proposal.eligible?"eng-ready":"eng-hold"}>
      <h2 aria-live="polite">{status}</h2>
      {proposal.reasons.map(reason=><p key={reason}>{reason}</p>)}
      <p>Human decision for this scope and strategy only. No external request or database change. Export before leaving to keep a record.</p>
      {decision?<p>{decision.note} · {decision.at}</p>:requested?<div className="pg-input">
        <label htmlFor="review-note">Review reason</label>
        <textarea id="review-note" value={note} maxLength={500} onChange={e=>setNote(e.target.value)}/>
        <div className="pg-links">{(["approve","reject"] as const).map(action=>
          <button key={action} className={action==="approve"?"primary":"secondary"} disabled={!note.trim() || (!proposal.eligible && action==="approve")}
            onClick={()=>setDecision(decide(report,id,action,note))}>{action==="approve"?"Approve staging simulation":"Reject change"}</button>)}</div>
      </div>:<button className="primary" disabled={!proposal.eligible} onClick={()=>setRequested(true)}>Request human approval</button>}
      <button className="secondary" onClick={()=>downloadText("sql-review.json",format(packet))}>Export review packet</button>
    </section>
  </>;
}

function Case({report,source}:{report:Investigation;source:string}) {
  const [id,setId]=useState(report.recommended);
  const [model,setModel]=useState("");
  const [busy,setBusy]=useState(false);
  const task=useRef<AbortController|null>(null);
  useEffect(()=>()=>task.current?.abort(),[]);
  async function ask() {
    const controller=new AbortController();
    task.current=controller;
    const timeout=setTimeout(()=>controller.abort(),30000);
    setBusy(true);
    try {
      const answer=await consult(report,(window as Window & {LanguageModel?:LocalModel}).LanguageModel,controller.signal);
      if(controller.signal.aborted) throw Error();
      setId(answer.id);
      setModel("Local AI prioritised "+answer.relation+" and selected "+labels[answer.id]+". All financial checks still apply.");
    } catch {
      setModel("Local AI unavailable or response rejected. The measured comparison remains available.");
    } finally {clearTimeout(timeout);setBusy(false);}
  }
  const [base]=report.results;
  const candidate=report.results.find(r=>r.id===id)!;
  const proposal=recommend(report,id);
  const scripts=templates[report.scope];
  return <>
    <div className="pg-summary">
      <div>Baseline median<strong>{fmt(base.median)} ms</strong></div>
      <div>Selected median<strong>{fmt(candidate.median)} ms</strong></div>
      <div>Speed ratio<strong>{fmt(proposal.ratio)}×</strong></div>
      <div>Release check<strong>{proposal.eligible?"Review":"Hold"}</strong></div>
    </div>
    <div className="pg-grid">
      <section>
        <h2>Root cause <small>{report.scope==="aud"?"AUD only":"Full portfolio"}</small></h2>
        <p>PostgreSQL {report.postgres} · {fmt(report.trades)} synthetic trades seeded · {report.totals[0]} in scope</p>
        {base.scans.length===0 && <p>Expected repeated scans were absent. Investigate the plan manually.</p>}
        {base.scans.map((scan,i)=><div className="eng-scan" key={i}>
          <strong>{scan.relation}</strong> · {fmt(scan.loops??0)} scans
          <p>{scan.relation==="trade_legs"?"The correlated leg count repeatedly reads the legs table. Group counts once or index trade_id.":"The latest-date lookup searches valuations for each trade. Group the latest date once or index trade_id and descending valuation_date."}</p>
        </div>)}
        <p>{candidate.scans.length} repeated scans of these tables flagged in the candidate.</p>
        <Script title="Proposed SQL rewrite" sql={scripts.rewrite}/>
        <Script title="Proposed indexes" sql={scripts.deploy}/>
      </section>
      <section>
        <h2>Isolated benchmark</h2>
        <p>Median of {base.samples.length} runs per strategy. Select an alternative to recalculate the release checks.</p>
        <div className="eng-runs">{report.results.map(r=><button key={r.id} disabled={busy||r.id==="legacy"} aria-pressed={id===r.id}
          onClick={()=>{if(r.id!=="legacy" && r.id!==id){setId(r.id);setModel("");}}}>
          <span>{labels[r.id]}</span><strong>{fmt(r.median)} ms</strong>
          <progress aria-label={labels[r.id]+" median milliseconds"} max={Math.max(...report.results.map(x=>x.median))} value={r.median}/>
        </button>)}</div>
        <p>{report.hasImprovement?"Fastest matching improvement · "+labels[report.recommended]:"No matching improvement found."}</p>
        <details><summary>View timings in milliseconds</summary>{report.results.map(r=><p key={r.id}>{labels[r.id]} · {r.samples.join(" / ")}</p>)}</details>
      </section>
    </div>
    <div className="pg-ai">
      <button className="secondary" disabled={busy} onClick={ask}>{busy?"Evaluating…":"Ask local AI to choose"}</button>
      <span role="status">{model||"Optional Chrome model. It receives only recognised scan names, counts and timings. It cannot execute SQL or approve changes."}</span>
    </div>
    <Review key={id} report={report} id={id} source={source} model={model}/>
  </>;
}

export function SqlEngineer() {
  const [current,setCurrent]=useState(()=>({source:"Full portfolio",report:investigate(portfolio),revision:0}));
  const [error,setError]=useState("");
  const generation=useRef(0);
  function load(source:string,input:unknown) {
    const report=investigate(input);
    setCurrent({source,report,revision:++generation.current});
    setError("");
  }
  return <div className="pg eng">
    <header className="page-head"><div><div className="eyebrow">Performance engineering · Synthetic EOD exposure</div>
      <h1>SQL engineer</h1><p>Trace a slow report from execution plan to human review.</p></div></header>
    <div className="pg-modes">{Object.entries(choices).map(([name,input])=>
      <button key={name} aria-pressed={current.source===name} onClick={()=>load(name,input)}>{name}</button>)}</div>
    <details><summary>Run a fresh benchmark or import evidence</summary>
      <p>Examples replay measured PostgreSQL runs. For a fresh run, follow the <a href="https://github.com/TheKhozaChain/Murex_FDE/tree/main/database-performance-lab#sql-engineer">local setup</a>. Load investigation.json here. Files stay in this tab. Imported evidence is self-reported.</p>
      <pre>npm run engineer -- --full</pre>
      <input aria-label="Load investigation JSON" type="file" accept=".json" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value="";
        if(!file)return;
        const revision=++generation.current;
        try {
          if(file.size>2*1024*1024)throw Error();
          const input=JSON.parse(await file.text());
          if(revision===generation.current)load("Imported run",input);
        } catch {if(revision===generation.current)setError("Invalid or unsupported evidence. Use a current investigation.json under 2 MiB. Previous results remain selected.");}
      }}/>
      {error && <p role="alert">{error}</p>}
    </details>
    <p>{current.source==="Imported run"?"Imported evidence":"Recorded benchmark"} · Changing scope or strategy starts a new review.</p>
    <Case key={current.revision} report={current.report} source={current.source}/>
  </div>;
}
