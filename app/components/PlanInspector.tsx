"use client";

import { useEffect, useRef, useState } from "react";
import report from "../../data/postgres-benchmark.json";
import { analyse, maxBytes, type Analysis } from "../../src/sql/analyse";
import { review, type LocalModel } from "../../src/sql/review";
import { downloadText } from "./CaseOverview";

const labels = {
  legacy: "Legacy SQL", rewrite: "Rewritten SQL",
  legacyIndexed: "Legacy + indexes", rewriteIndexed: "Rewrite + indexes",
};
type Strategy = keyof typeof labels;
const keys = Object.keys(labels) as Strategy[];
const plans = keys.map(key => analyse(JSON.stringify(report.runs[key].plan)));
const fmt = (n?:number) => n === undefined ? "—" : n.toLocaleString("en-AU",{maximumFractionDigits:3});
const time = (n?:number) => n === undefined ? "Unmeasured" : fmt(n) + " ms";
const base = "https://github.com/TheKhozaChain/Murex_FDE/blob/main/database-performance-lab/";
const residualNames: Record<string,string> = { total_mtm_aud:"MTM", total_unrealized_pnl_aud:"Unrealised P&L", total_realized_pnl_aud:"Realised P&L" };

function InputPlan({label, text, update}:{label:string; text:string; update:(text:string)=>void}) {
  const [error,setError] = useState("");
  const read = useRef(0);
  useEffect(()=>()=>{read.current++;},[]);
  function change(value:string) {
    read.current++;
    setError("");
    update(value);
  }
  return <div className="pg-input"><strong>{label}</strong>
    <textarea spellCheck={false} autoComplete="off" aria-label={label} placeholder="Paste EXPLAIN JSON" value={text} onChange={e=>change(e.target.value)} />
    <input type="file" accept=".json,application/json" aria-label={"Load " + label} onChange={async e=>{
      const file=e.target.files?.[0];
      if (!file) return;
      e.target.value="";
      change(" ");
      const id=read.current;
      if(file.size > maxBytes) return setError("Choose a file of 2 MiB or less.");
      try {
        const value=await file.text();
        if(id===read.current) { if (value.trim()) change(value); else setError("This file is empty."); }
      } catch { if(id===read.current) setError("Unable to read this file."); }
    }}/>
    {error && <span role="alert">{error}</span>}
  </div>;
}

function LocalReview({plan}:{plan:Analysis}) {
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController | null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function ask() {
    const task=new AbortController();
    controller.current=task;
    setBusy(true);
    setNote("");
    const start=performance.now();
    const deadline=setTimeout(()=>task.abort(),30000);
    try {
      const model=(window as Window & {LanguageModel?:LocalModel}).LanguageModel;
      const {finding,reason}=await review(plan,model,task.signal);
      if (!task.signal.aborted) setNote("Model hypothesis · Node " + finding.node + " · " + finding.title + " · " + Math.round(performance.now()-start) + " ms — " + reason);
    } catch {
      setNote("Local AI unavailable or response rejected. Use the verified plan findings below. The optional review needs an installed Chrome language model.");
    } finally {clearTimeout(deadline);setBusy(false);}
  }
  return <div className="pg-ai">
    <button className="secondary" onClick={ask} disabled={busy || !plan.findings.length}>{busy?"Reviewing…":"Review with local AI"}</button>
    <span role="status">{note || "Optional second opinion. Only finding codes and metrics reach the on-device model. It cannot execute SQL."}</span>
  </div>;
}

function Detail({plan}:{plan:Analysis}) {
  const [selected,setSelected]=useState(plan.findings[0]?.node ?? 1);
  const node=plan.nodes[selected-1];
  const findings=plan.findings.filter(f=>f.node===selected);
  const max=Math.max(...plan.nodes.map(n=>n.time??0));
  return <>
    <LocalReview plan={plan}/>
    <div className="pg-grid">
      <section className="pg-tree">
        <h2>Execution tree <small>{plan.nodes.length} nodes</small></h2>
        <p>Inclusive time across loops. Parent and child times overlap.</p>
        <div className="pg-list">{plan.nodes.map(n=><button key={n.id} aria-pressed={selected===n.id} onClick={()=>setSelected(n.id)}>
          <span style={{paddingLeft:Math.min(n.depth,8)*10}}><b>{n.id}</b> {n.name} {n.relation}</span>
          <span>{n.time===undefined?"—":time(n.time)}</span>
          <i><i style={{width:(max && n.time ? n.time/max*100 : 0)+"%"}}/></i>
        </button>)}</div>
      </section>
      <section className="pg-notes">
        <h2>Findings <small>{plan.findings.length} signals</small></h2>
        <div className="pg-tags">{plan.findings.map(f=><button key={f.rule+f.node} aria-pressed={f.node===selected} onClick={()=>setSelected(f.node)}>#{f.node} {f.title}</button>)}</div>
        <div aria-live="polite">
          <h3>#{node.id} · {node.name} {node.relation}</h3>
          <dl>{[["Estimated rows",node.estimate],["Rows / loop",node.rows],["Loops",node.loops],["Planner cost",node.cost]].map(([title,value])=><div key={title}><dt>{title}</dt><dd>{fmt(value as number | undefined)}</dd></div>)}</dl>
          {!findings.length && <p>No rule fired here. Missing timings appear as dashes. A sequential scan alone can be appropriate.</p>}
          {findings.map(f=><article key={f.rule}><strong>{f.title}</strong><p>{f.evidence}</p><p>{f.action}</p></article>)}
        </div>
      </section>
    </div>
  </>;
}

export function PlanInspector() {
  const [custom,setCustom]=useState(false);
  const [strategy,setStrategy]=useState<Strategy>("legacyIndexed");
  const [raw,setRaw]=useState(["",""]);
  const [inputs,setInputs]=useState<Analysis[]>([]);
  const [side,setSide]=useState(0);
  const [error,setError]=useState("");
  function clear() {setError("");setInputs([]);setSide(0);}
  function compare() {
    try {
      if (raw[1] && !raw[1].trim()) throw Error("Provide a valid candidate plan or clear the second box.");
      const before=analyse(raw[0]);
      setInputs(raw[1].trim()?[before,analyse(raw[1])]:[before]);
      setSide(0);setError("");
    } catch(e) {clear();setError(e instanceof Error?e.message:"Check the JSON format.");}
  }
  const pair=custom?inputs:[plans[0],plans[keys.indexOf(strategy)]];
  const plan=pair[side];
  const before=custom?pair[0]?.execution:report.runs.legacy.median;
  const after=custom?pair[1]?.execution:report.runs[strategy].median;
  const ratio=before && after ? fmt(before/after)+"×" : "—";
  function exportReport() {
    const data={source:custom?"User plans, no reconciliation":"Synthetic benchmark, medians",beforeMs:before,afterMs:after,
      plans:pair.map(p=>({executionMs:p.execution,nodes:p.nodes.map(n=>({id:n.id,rows:n.rows,estimated:n.estimate,loops:n.loops,inclusiveMs:n.time})),findings:p.findings})),
      benchmark:custom?undefined:{strategy,groups:report.groups,residuals:report.residuals}};
    downloadText("plan-review.json",JSON.stringify(data,null,2));
  }
  return <div className="pg">
    <header className="page-head"><div><div className="eyebrow">PostgreSQL · Performance engineering</div>
      <h1>SQL plan analyser</h1><p>Find expensive scans, check row estimates and compare a proposed change.</p></div>
      {plan && <button className="secondary" onClick={exportReport}>Export review</button>}
    </header>
    <div className="pg-modes">{["Measured example","Use my plans"].map((s,i)=><button key={s} aria-pressed={custom===Boolean(i)} onClick={()=>{setCustom(Boolean(i));setSide(0);}}>{s}</button>)}</div>
    {custom ? <section className="pg-import">
      <p>Paste or load one PostgreSQL JSON plan per box, up to 2 MiB. The files stay in this tab. Remove sensitive literals first. This tool never runs your SQL.</p>
      <code>EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT …</code>
      <p>ANALYZE executes the statement in your database. Use a safe test environment or omit ANALYZE for estimates only.</p>
      <div className="pg-pair">{["Baseline plan","Candidate plan (optional)"].map((label,i)=><InputPlan key={label} label={label} text={raw[i]} update={value=>{clear();setRaw(prev=>prev.map((s,j)=>i===j?value:s));}}/>)}</div>
      <button className="primary" onClick={compare}>Analyse plans</button>
      {error && <p role="alert">{error}</p>}
    </section> : <section className="pg-example">
      <h2>End-of-day exposure <small>PostgreSQL {report.postgres} · {fmt(report.trades)} synthetic trades</small></h2>
      <p>Choose a candidate to compare with the original query. Each time is the median of {report.runs.legacy.samples.length} measured runs. The trees show the first run.</p>
      <div className="pg-strategies">{keys.slice(1).map(key=><button key={key} aria-pressed={strategy===key} onClick={()=>{setStrategy(key);setSide(1);}}>
        {labels[key]}<strong>{time(report.runs[key].median)}</strong></button>)}</div>
    </section>}
    {plan && <>
      <div className="pg-summary">
        <div>Baseline<strong>{time(before)}</strong></div>
        <div>Candidate<strong>{time(after)}</strong></div>
        <div>Baseline ÷ candidate<strong>{ratio}</strong></div>
        <div>Group comparisons<strong>{custom?"Unchecked":report.comparisons+" matched"}</strong></div>
      </div>
      {custom ? <p>Timings alone cannot establish equivalent results. Compare identical workloads, parameters and cache conditions.</p> :
        <details className="pg-proof"><summary>Reconciliation and raw timings · {report.groups} groups · independent totals differ</summary>
          <p>All four reports matched across seven metrics per group. Sums of rounded groups minus independent totals in AUD exceed zero-cent tolerance for {Object.entries(report.residuals).filter(([,d])=>Number(d)!==0).map(([k,d])=>(residualNames[k]??k)+" "+(Number(d)>0?"+":"")+d).join(", ")}.</p>
          {keys.map(key=><p key={key}>{labels[key]} · {report.runs[key].samples.join(" / ")} ms</p>)}
          <div className="pg-links">{[["Original SQL","sql/exposure_report.sql"],["Rewrite","sql/exposure_report_new.sql"],["Indexes","migrations/deploy.sql"],["Rollback","migrations/rollback.sql"],["Reproduce","README.md"]].map(([name,path])=><a key={path} href={base+path}>{name}</a>)}</div>
        </details>}
      <div className="pg-modes">{pair.map((p,i)=><button key={i} aria-pressed={i===side} onClick={()=>setSide(i)}>{i? "Candidate tree":"Baseline tree"} · {time(p.execution)}</button>)}</div>
      <Detail key={String(custom)+side+strategy} plan={plan}/>
    </>}
  </div>;
}
