"use client";
import {ExecutiveDownload} from "./ExecutiveDownload";

import { useState } from "react";
import evidence from "../../data/sql-tournament.json";
import replay from "../../data/mini-replay.json";
import recovery from "../../data/enterprise-recovery.json";
import pilot from "../../data/enterprise-live.json";
import enterprise from "../../data/enterprise.json";
import repeats from "../../data/sql-repeats.json";
import { downloadText } from "./CaseOverview";

const names: Record<string,string> = {
  offline:"Offline rules", mini:"GPT-5.4 mini", astra:"GPT-6.3 Astra",
  fable:"Claude Fable 5.2", opus:"Claude Opus 5.5", sonnet:"Claude Sonnet 5.5",
};
const measures = {ms:"Query time",seconds:"Total time",usd:"API cost",gain:"Speedup"};
type Measure = keyof typeof measures;
type Row = typeof evidence.records[number];
const money = (v:number) => v ? "$"+v.toFixed(4) : "$0";
const pretty = (row:Row,k:Measure) => k==="ms" ? row.ms?.toFixed(2)+" ms" : k==="usd" ? money(row.usd) : k==="gain" ? row.gain?.toFixed(1)+"×" : row.seconds.toFixed(2)+" s";
const files = "https://github.com/TheKhozaChain/Murex_FDE/tree/main/database-performance-lab/autonomous";
const columns = ["model","session","pass","baseline","ms","gain","seconds","proposal","usd","tokens","attempts","comparisons","rollback","sha256"] as const;

const tasks = [
  ["Book exposure","Preserve all seven financial measures while speeding up the AUD report."],
  ["First-leg notional","Calculate rates notional from leg one without counting the same trade twice."],
  ["Valuation cutoff","Use the latest eligible price per trade, even when the cutoff snapshot is missing. Keep later prices out."],
  ["Missing legs","Keep trades with no legs, return a zero count and use trade notional when the first leg is missing."]
];

const pilotProfiles = ["sonnet","astra","fable","mini","opus","offline"];
const pilotGroups = pilotProfiles.map(profile=>{
  const rows = pilot.rows.filter(r=>r.profile===profile);
  const passed = rows.filter(r=>r.passed).length;
  const usd = rows.reduce((sum,r)=>sum+r.usd,0);
  const seconds=rows.map(r=>r.seconds).sort((a,b)=>a-b);
  return {profile,rows,passed,usd,median:(seconds[1]+seconds[2])/2};
});

function PilotPanel(){
  const [selected,select]=useState("opus");
  const [level,setLevel]=useState(3);
  const group=pilotGroups.find(g=>g.profile===selected)!;
  const trial=group.rows[level];
  function exportPilot(){
    const keys=["case","model","passed","failure","baseline","ms","gain","checks","seconds","usd","sha256"] as const;
    downloadText("enterprise-first-pass.csv",[keys.join(","),...pilot.rows.map(r=>keys.map(k=>r[k]).join(","))].join("\n"));
  }
  return <section className="v4-panel pilot">
    <div className="eyebrow">Enterprise benchmark · PostgreSQL · 2,000 trades</div>
    <h2>First-attempt results</h2><p><a href="#benchmark">Read the AI Engineering Benchmark Report →</a></p>
    <div className="v4-strip">
      <div><small>Model trials passed</small><b>18 / 20</b><span>One proposal per task</span></div>
      <div><small>Perfect scores</small><b>3 of 5</b><span>Sonnet, Astra and Fable</span></div>
      <div><small>Lowest cost at 4/4</small><b>$0.0911</b><span>Sonnet · four trials</span></div>
      <div><small>First-attempt cost</small><b>${pilot.usd.toFixed(4)}</b><span>USD · all models</span></div>
    </div>
    <p>Select a level result to inspect it. Cells show query speedup against each trial’s baseline. The target was 2× within 2 seconds.</p>
    <div className="pilot-scroll"><table><thead><tr><th>Engineer</th><th>Passed</th>
      {tasks.map(([title],i)=><th key={title} title={title}>L{i+1}</th>)}
      <th>Total USD</th><th>USD / pass</th><th>Median trial</th></tr></thead>
      <tbody>{pilotGroups.map(g=><tr key={g.profile}>
        <th scope="row">{g.profile==="offline"?"SQL reference":names[g.profile]}</th>
        <td>{g.passed}/4</td>
        {g.rows.map((r,i)=><td key={r.case}><button className={r.passed?"ok":"miss"}
          aria-pressed={selected===g.profile && i===level}
          aria-label={r.model+" "+tasks[i][0]+" "+(r.passed?"passed "+r.gain+" times":"failed "+r.failure)}
          onClick={()=>{select(g.profile);setLevel(i)}}>{r.passed?r.gain?.toFixed(2)+"×":"Failed"}</button></td>)}
        <td>{g.usd.toFixed(4)}</td><td>{(g.usd/g.passed).toFixed(4)}</td><td>{g.median.toFixed(2)} s</td>
      </tr>)}</tbody></table></div>
    <div className="pilot-detail" aria-live="polite">
      <strong>{selected==="offline"?"SQL reference":names[selected]} · L{level+1} {tasks[level][0]} · {trial.passed?"Passed":trial.failure}</strong>
      <p>{trial.passed?trial.checks+" exact comparisons passed, followed by a second seed and rollback check.":selected==="mini"?
      "Mini proposed more than the one allowed index. Validation stopped before execution, so SQL correctness remains unknown.":
      "Opus matched all 336 initial comparisons but ran 12.6% slower. The plan shows 83 executions of a window aggregation. The second seed and rollback were never reached."}</p>
      <small>Baseline {trial.baseline.toFixed(2)} ms · Candidate {trial.ms===null?"not run":trial.ms.toFixed(2)+" ms"} · Trial {trial.seconds.toFixed(2)} s · US${trial.usd.toFixed(6)}</small>
      <details><summary>Timing samples and evidence hash</summary>
      <p>{trial.samples.length?trial.samples.join(" / ")+" ms":"No candidate samples"}</p><code>{trial.sha256}</code></details>
    </div>
    <p>One trial per model and level. Astra and Fable used medium effort with 12,000 output tokens allowed. Others used default effort and a 4,000-token cap. Costs include failed attempts. The reference is excluded from model totals.</p>
    <section className="retry-results">
      <h3>Self-correction · 1 of 2 recovered</h3>
      <p>Each model received its own failure feedback once. That brought the total to <b>19 of 20 tasks passed</b> after retries. The first-attempt scores above stay unchanged.</p>
      <div className="retry-grid">{recovery.rows.map(r=>
        <article key={r.profile} className={r.passed?"ok":"miss"}>
          <strong>{names[r.profile]} · {r.passed?"L4 · Self-corrected":"L2 · Failed again"}</strong>
          <p>{r.passed?
            <>Opus reduced its query time from 48.653 ms on the first attempt to <b>{r.ms} ms</b> on retry. It ran {r.gain}× faster than the retry baseline of {r.baseline} ms. All {r.checks} comparisons, the second seed and rollback passed.</>:
            <>Mini again exceeded the one-index limit. The validator stopped both attempts before execution. Query speed and financial correctness remain unknown.</>}</p>
          <small>Retry cost · US${r.usd.toFixed(6)}</small>
          <details><summary>Retry evidence</summary>
            <p>{r.samples.length?"Samples in ms · "+r.samples.join(" / "):"No timing samples"} · SHA-256</p>
            <code>{r.sha256}</code>
          </details>
        </article>)}</div>
      <p>Additional estimated cost <b>US${recovery.usd.toFixed(5)}</b> · Total including retries <b>US${(pilot.usd+recovery.usd).toFixed(5)}</b> · No fallback model used</p>
      <button className="secondary" onClick={()=>{
        const keys=["case","profile","passed","detail","baseline","ms","gain","checks","secondSeed","rollback","usd","sha256"] as const;
        downloadText("enterprise-recovery.csv",[keys.join(","),...recovery.rows.map(r=>keys.map(k=>r[k]).join(","))].join("\n"));
      }}>Recovery CSV</button>
    </section>
    <button className="secondary" onClick={exportPilot}>First-attempt CSV</button> <a href={files+"#self-correction"}>Recovery methodology</a>
  </section>;
}

function EnterprisePanel(){
  const [level,select]=useState(0);
  const r=enterprise.results[level];
  return <section className="v4-panel benchmark">
    <div className="eyebrow">Enterprise benchmark · PostgreSQL · 2,000 trades</div>
    <h2>Four levels of SQL optimisation</h2>
    <p>Each reference query cleared a 2× target and a 2-second deadline. These separate CI timings illustrate the tasks and are excluded from the live results.</p>
    <div className="levels">{tasks.map(([title],i)=>
      <button key={title} aria-pressed={level===i} onClick={()=>select(i)}>
        <small>LEVEL {i+1} · {enterprise.results[i].cap} NEW {enterprise.results[i].cap===1?"INDEX":"INDEXES"}</small>
        <strong>{title}</strong>
      </button>)}</div>
    <div aria-live="polite">
      <p>{tasks[level][1]}</p>
      <div className="v4-strip">
        <div><small>Original median</small><b>{r.baseline.toFixed(2)} ms</b></div>
        <div><small>Reference median</small><b>{r.ms.toFixed(2)} ms</b></div>
        <div><small>Speedup</small><b>{r.gain.toFixed(1)}×</b></div>
        <div><small>Exact checks</small><b>{r.checks} / {r.checks}</b></div>
      </div>
      <p>Reference SQL used zero new indexes. Three samples in milliseconds were {r.samples.join(", ")}. A second seed and rollback check passed.</p>
    </div>
    <a href={files+"#enterprise-benchmark"}>Run the benchmark locally</a> · <a href={enterprise.run}>Inspect CI evidence</a>
  </section>;
}

export function EngineerBoard(){
  const [measure, setMeasure] = useState<Measure>("ms");
  const [cloud, setCloud] = useState(false);
  const [pick, setPick] = useState("offline");
  const [runs, setRuns] = useState(100);
  const [target, setTarget] = useState(10);
  const [scope, setScope] = useState("AUD");
  const [budget, setBudget] = useState(0.15);
  const rows = evidence.records.filter(r=>!cloud || r.profile!=="offline").sort((a,b)=>
    Number(b.pass)-Number(a.pass) || ((a[measure]??0)-(b[measure]??0))*(measure==="gain"?-1:1));
  const active=rows.find(r=>r.profile===pick) ?? rows[0];
  const max = Math.max(...rows.filter(r=>r.pass).map(r=>r[measure]??0));
  const eligible=evidence.records.filter(r=>r.pass && r.ms!==null && r.ms<=target && r.usd<=budget)
    .sort((a,b)=>a.usd-b.usd || a.seconds-b.seconds);
  const chosen=eligible[0];
  function exportRows(){
    downloadText("murex-v4-aud.csv",[[...columns,"outcome"].join(","),...rows.map(r=>[...columns.map(k=>r[k]),r.pass?"Ready for review":"Failed validation"].join(","))].join("\n"));
  }
  return <div className="v4">
    <header className="page-head"><div><div className="eyebrow">SQL engineering · V4.3</div>
      <h1>Engineer leaderboard</h1><p>Synthetic reports · PostgreSQL and SQLite</p></div>
      <div className="v4-actions"><ExecutiveDownload/><button className="secondary" onClick={exportRows}>AUD CSV</button>
      <button className="secondary" onClick={()=>downloadText("sql-evidence.json",JSON.stringify({evidence,repeats,replay,enterprise,pilot,recovery},null,2))}>Evidence JSON</button></div></header>
    <PilotPanel/>
    <EnterprisePanel/>
    <h2 style={{marginTop:32}}>Historical AUD tournament</h2>
    <p>PostgreSQL · 20,000 synthetic trades · 30 November 2026</p>
    <div className="v4-strip"><div><small>Fastest query</small><b>4.41 ms</b><span>Offline rules · two indexes</span></div>
      <div><small>Fastest cloud query</small><b>4.75 ms</b><span>Fable · three indexes and rewrite</span></div>
      <div><small>Lowest cloud cost to pass</small><b>$0.0166</b><span>Astra · original SQL preserved</span></div>
      <div><small>Financial checks</small><b>504 / 504</b><span>For each of five accepted trials</span></div></div>
    <div className="v4-layout">
      <section className="v4-panel">
        <h2>Verified outcomes</h2>
        <div className="v4-tools"><label>Sort by <select value={measure} onChange={e=>setMeasure(e.target.value as Measure)}>{Object.entries(measures).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
        <label><input type="checkbox" checked={cloud} onChange={e=>setCloud(e.target.checked)}/> Cloud only</label></div>
        <p>Bar length shows {measures[measure].toLowerCase()}. {measure==="gain"?"Higher":"Lower"} is better. Select a row to inspect it.</p>
        {rows.map((r,i)=><button key={r.profile} aria-pressed={active.profile===r.profile} className="v4-row" onClick={()=>setPick(r.profile)}>
          <span>{r.pass?i+1:"–"}</span><span><strong>{names[r.profile]}</strong>
          {r.pass?<i><span style={{width:Math.max(1,(r[measure]??0)*100/max)+"%"}}/></i>:<small>Failed validation · replay passed 3/3</small>}</span>
          <b>{r.pass?pretty(r,measure):"—"}</b></button>)}
        <p>Two sessions used identical baseline rows and controls. Each entry shows one trial. The three query samples per trial overlap for the top three, so their ordering may change.</p>
      </section>
      <section aria-live="polite" className="v4-panel">
        <div className="eyebrow">Session {active.session} · {active.pass?"Ready for review":"Failed validation"}</div>
        <h2>{names[active.profile]}</h2>
        <p>{!active.pass?"The original validator rejected the names latest_v and latest. None of the three candidates ran in that trial. See the separate PostgreSQL replay below.":active.rewrite?"Rewrote the query and added indexes.":"Preserved the original query and added indexes."}</p>
        <dl>{Object.entries({"Baseline":active.baseline.toFixed(2)+" ms","Median query":active.pass?pretty(active,"ms"):"—","Speedup":active.pass?pretty(active,"gain"):"—","Investigation":pretty(active,"seconds"),"Proposal time":active.proposal.toFixed(3)+" s","Estimated API cost":"US$"+active.usd.toFixed(6),"Tokens":active.tokens.toLocaleString("en-US"),"Attempts":active.attempts,"Second seed + rollback":active.rollback?"Passed":"Not reached"}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <details><summary>Samples, indexes and evidence hash</summary>
          <p>{active.samples.length?active.samples.join(" / ")+" ms":"No samples"}</p>
          {active.indexes.map(sql=><code key={sql}>{sql}</code>)}<small>SHA-256</small><code>{active.sha256}</code></details>
      </section>
    </div>
    <section className="v4-panel">
      <div className="eyebrow">Failure analysis · GPT-5.4 mini</div>
      <h2>Original validation failed. All three SQL replays passed.</h2>
      <p>The original validator blocked the names <code style={{display:"inline"}}>latest_v</code> and <code style={{display:"inline"}}>latest</code> before execution. With the updated parser, every saved query matched all 504 comparisons, beat the 50× target and passed the second seed and rollback checks.</p>
      <div className="v4-replay">{replay.attempts.map(r=><div key={r.attempt}>
        <small>Attempt {r.attempt} · {r.passed?"Passed":"Failed"}</small>
        <strong>{r.gain.toFixed(1)}× faster</strong>
        <span>{r.baseline.toFixed(1)} → {r.ms.toFixed(2)} ms</span>
        <details><summary>Three samples</summary>{r.samples.join(" / ")} ms</details>
      </div>)}</div>
      <p>Only SQL was saved. We added no indexes and made no new model calls. The replay used a different machine, so its timings stay outside the original rankings. <a href={replay.source}>View the PostgreSQL run</a></p>
    </section>
    <section className="v4-panel">
      <div className="eyebrow">What if · recorded results only</div><h2>Routing and operational impact</h2>
      <p>Explore the lowest-cost passing strategy under a query deadline. This browser replay sends no requests. The local router can test new proposals when the offline engineer misses a target.</p>
      <div className="v4-tools"><label>Scope <select value={scope} onChange={e=>setScope(e.target.value)}><option>AUD</option><option>Full portfolio</option></select></label>
      <label>Deadline <select value={target} onChange={e=>setTarget(+e.target.value)}>{[4,4.8,5,10,20].map(n=><option value={n} key={n}>{n} ms</option>)}</select></label>
      <label>Cloud budget <select value={budget} onChange={e=>setBudget(+e.target.value)}>{[0,0.02,0.05,0.15].map(n=><option value={n} key={n}>US${n}</option>)}</select></label>
      <label>Monthly runs <select value={runs} onChange={e=>setRuns(+e.target.value)}>{[10,100,1000,10000].map(n=><option key={n}>{n}</option>)}</select></label></div>
      <div className="v4-result">{scope!=="AUD"?<><b>Hold for reconciliation</b><p>The separate portfolio controls differ by AUD 0.04 on MTM and AUD 0.01 on unrealised P&amp;L. Changing models cannot clear this hold.</p></>:!chosen?<><b>No measured candidate meets the deadline</b><p>Escalate for a new investigation. Keep release on hold.</p></>:<>
        <b>{names[chosen.profile]} · {pretty(chosen,"ms")} · human review required</b>
        <p>At {runs.toLocaleString("en-US")} runs, the measured query reduction projects to {((chosen.baseline-(chosen.ms??0))*runs/60000).toFixed(2)} database minutes saved per month. This excludes setup, index maintenance and analyst time.</p>
        <p>{eligible.find(r=>r.profile!=="offline")?"Lowest-cost cloud alternative within these limits is "+names[eligible.find(r=>r.profile!=="offline")!.profile]+".":"No cloud result fits both limits."} API cost applies per investigation.</p></>}</div>
    </section>
    <section className="v4-panel"><h2>Repeatability on SQLite</h2>
    <p>21 offline trials · 2,000 synthetic trades · 5× target. Intervals are 95% bootstrap estimates over seven trial medians per case. These timings are separate from the PostgreSQL comparison.</p>
    {repeats.map((r,i)=><details key={r.case}><summary>{["AUD exposure","First-leg notional","Portfolio hold"][i]} · {r.median.toFixed(3)} ms · {r.decision}</summary><p>Interval {r.bounds.join(" to ")} ms. Trial medians in ms were {r.samples.join(", ")}.</p></details>)}
    <p>Sessions A and B used different model settings. Sonnet and Opus are from A. The remaining rows are from B, including a retry for Astra and Fable at medium effort. API costs are estimates for the displayed trials only.</p>
    <a href={files}>Inspect the local runner and methodology</a></section>
    <section className="v4-panel"><h2>How the router decides</h2>
    <video controls preload="metadata" muted playsInline poster="/media/sql-v4.png" aria-label="Silent illustrated walkthrough of the SQL router and benchmark" src="/media/sql-v4.mp4"/>
    <p>The local runner tests rules first, escalates missed targets within budget, checks a second seed and rehearses rollback. Any independent financial mismatch stops the route.</p></section>
  </div>;
}
