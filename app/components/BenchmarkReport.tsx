"use client";
import {ExecutiveDownload} from "./ExecutiveDownload";
import {useState} from "react";
import {models, results, workloads, monthlyCost} from "../../src/evaluation/engineering-benchmark";
import {downloadText} from "./CaseOverview";

const repo="https://github.com/TheKhozaChain/Murex_FDE/blob/main/";
const rounded=(n:number)=>n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const usd=(n:number)=>"$"+n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
export function BenchmarkReport(){
  const [level,setLevel]=useState(0);
  const [volume,setVolume]=useState(10000);
  const [retry,setRetry]=useState(true);
  const peak=Math.max(...results.map(r=>r.trials[level].gain??0));
  const high=Math.max(...models.map(r=>monthlyCost(r,volume,retry)));
  function exportCsv(){
    const rows=models.map(r=>[r.name,r.passes,r.final,r.initial.toFixed(8),r.extra.toFixed(8),r.seconds.toFixed(3),
      r.gain?.toFixed(4)??"",volume,retry,monthlyCost(r,volume,retry).toFixed(2)].join(","));
    downloadText("engineering-benchmark.csv",["model,first_passes,final_passes,first_usd,retry_usd,median_trial_seconds,median_speedup_all_pass,monthly_tasks,include_retries,projected_monthly_usd",...rows].join("\n"));
  }
  return <article className="study">
    <header className="page-head"><div><div className="eyebrow">Research · 16 December 2026 · V4.3</div><h1>AI Engineering Benchmark Report</h1></div>
      <div className="head-actions"><ExecutiveDownload/><button className="secondary" onClick={exportCsv}>Export CSV</button><button className="secondary" onClick={()=>window.print()}>Print page</button></div></header>
    <section className="study-lead">
      <div>PostgreSQL · Synthetic trading data · 2,000 trades</div>
      <h2>Three models passed every task. The cheapest of those cost nine cents.</h2>
      <p>Claude Sonnet 5.5 completed all four tasks for US$0.0911. GPT-6.3 Astra delivered the highest median query speedup among the three, at 10.90×. No task in this pilot required the most expensive model.</p>
      <div className="study-stats"><div><b>18 / 20</b>First attempts passed</div><div><b>19 / 20</b>After two retries</div><div><b>US$1.06186</b>Total estimated API cost</div></div>
    </section>
    <section><h2>01 &nbsp; What did each model deliver?</h2>
      <p>First-attempt results, sorted by total API cost. A speedup of 10× means the original query took ten times as long as the candidate. Trial time includes generation, database setup and verification.</p>
      <div className="study-scroll"><table><thead><tr><th>Model</th><th>Passed</th><th>Total USD</th><th>USD / pass</th><th>Median trial</th><th>Median speedup</th></tr></thead>
      <tbody>{models.map(r=><tr key={r.profile}><th scope="row">{r.name}</th><td>{r.passes}/4</td><td>{r.initial.toFixed(4)}</td><td>{(r.initial/r.passes).toFixed(4)}</td><td>{rounded(r.seconds)} s</td><td>{r.gain===null?"—":r.gain.toFixed(2)+"×"}</td></tr>)}</tbody></table></div>
      <p>Only models with four passes receive an overall speedup. Cost per pass includes failed attempts. Mini was cheapest per pass but missed the index constraint twice.</p>
      <h3>Query speedup by workload</h3>
      <label className="study-choice">Workload <select value={level} onChange={e=>setLevel(Number(e.target.value))}>{workloads.map((title,i)=><option key={title} value={i}>L{i+1} · {title}</option>)}</select></label>
      <p>{["Preserve seven financial measures with up to three new indexes.","Calculate rates notional from the first leg with one new index allowed.","Find the last eligible valuation despite missing snapshots. No new indexes.","Keep trades without legs and use trade notional as a fallback. No new indexes."][level]}</p>
      <div aria-live="polite">{results.map(r=>{
        const t=r.trials[level];
        return <div className="study-bar" key={r.profile}><span>{r.name}</span><i><em className={!t.passed?"miss":r.profile==="offline"?"ref":""} style={{width:((t.gain??0)/peak*100)+"%"}}/></i>
        <b>{t.gain===null?"Rejected":rounded(t.gain)+"×"+(t.passed?"":" fail")}</b></div>;
      })}</div>
      <p>Each bar uses that trial’s baseline. The grey reference is a hand-built query for these fixtures. It passed all four tasks with zero API spend. Its development cost was outside the study.</p>
    </section>
    <section><h2>02 &nbsp; What did feedback change?</h2>
      <div className="study-pair"><div><h3>Opus · Recovered</h3><p>Its first L4 query matched all 336 checks but ran 12.6% slower than the original. After receiving the plan and failure feedback, Opus achieved 3.151 ms against a fresh 43.11 ms baseline. The 13.68× speedup passed the second seed and rollback gates.</p><b>Retry cost US$0.085584</b></div>
      <div><h3>Mini · Still blocked</h3><p>Both L2 proposals exceeded the single-index allowance. Validation stopped before execution, so neither attempt established whether the SQL was correct or fast enough. This was a constraint-following failure.</p><b>Retry cost US$0.003846</b></div></div>
      <p>Each failed task received one same-model retry. No fallback model ran. One recovery from two attempts gives too little evidence to predict future recovery rates.</p>
    </section>
    <section><h2>03 &nbsp; What would this workload cost?</h2>
      <p>Explore a monthly estimate using the same mix of four tasks. Changing the controls uses recorded costs only.</p>
      <div className="study-controls"><label>Monthly tasks <select value={volume} onChange={e=>setVolume(Number(e.target.value))}>{[100,1000,10000,100000].map(v=><option key={v} value={v}>{v.toLocaleString("en-US")}</option>)}</select></label>
      <label><input type="checkbox" checked={retry} onChange={e=>setRetry(e.target.checked)}/> Include observed retries</label></div>
      <div aria-live="polite">{models.map(r=>{
        const cost=monthlyCost(r,volume,retry);
        return <div className="study-bar" key={r.profile}><span>{r.name} · {retry?r.final:r.passes}/4</span><i><em style={{width:(cost/high*100)+"%"}}/></i><b>{usd(cost)}</b></div>;
      })}</div>
      <p>Projected monthly USD = measured model spend ÷ 4 × monthly tasks. Each count shows observed passes. Failed work still incurs cost. Estimates exclude human review, infrastructure, remediation and price changes.</p>
    </section>
    <section><h2>04 &nbsp; When should an enterprise pay more?</h2>
      <p><b>Start with known fixes.</b> Use the SQL reference for covered workloads. For unfamiliar work, pilot Sonnet as the lowest-cost model with four first-attempt passes.</p>
      <p><b>Test Astra when latency matters.</b> Its median trial took 11.43 seconds versus Sonnet’s 14.07. Validate that difference on the target database before changing routing.</p>
      <p><b>Escalate on evidence.</b> Compare premium models on unresolved cases and measure incremental recoveries per dollar. Fable cost 5.38× as much as Sonnet for the same four passes. A financial mismatch should stop the workflow for human review.</p>
    </section>
    <section><h2>05 &nbsp; Method and limits</h2>
      <p>Five models each attempted four synthetic PostgreSQL tasks once. Matched baseline fingerprints verify equivalent workload inputs. Query timings are medians of three samples. A pass required at least 2× speedup within two seconds, exact trade-group comparisons, independent totals, a fresh seed and rollback verification.</p>
      <p>Astra and Fable used medium effort and a 12,000-token output cap. The others used default effort and a 4,000-token cap. Costs use reported tokens and configured rates. A single proposal per task, fixed test order and unequal settings limit generalisation. The results cannot establish a universal capability ranking or production savings.</p>
      <p>Three timing samples measure an individual query. They do not measure how often a model will generate a successful proposal. Repeat the study on unseen workloads with matched settings and rotated order before procurement.</p>
      <div className="study-links"><a href="#leaderboard">Inspect trial evidence</a><a href={repo+"docs/engineering-benchmark.md"}>GitHub report</a><a href={repo+"data/enterprise-live.json"}>Original trials</a><a href={repo+"data/enterprise-recovery.json"}>Recovery evidence</a></div>
    </section>
  </article>;
}
