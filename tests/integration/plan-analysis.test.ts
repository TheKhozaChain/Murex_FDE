import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import report from "../../data/postgres-benchmark.json";
import { PlanInspector } from "../../app/components/PlanInspector";
import { analyse, maxBytes } from "../../src/sql/analyse";
import { review, type LocalModel } from "../../src/sql/review";

const scan = {"Node Type":"Seq Scan","Actual Loops":1,"Actual Rows":50,"Plan Rows":50};
const plan = (fields:object) => analyse(JSON.stringify([{Plan:{...scan,...fields}}]));
const rules = (fields:object) => plan(fields).findings.map(f=>f.rule);

test("all four captured plans have consistent samples, medians and reconciliation counts",()=>{
  assert.equal(report.groups * 7,report.comparisons);
  assert.equal(report.groups,72);
  assert.equal(report.trades,20000);
  assert.equal(Object.keys(report.runs).length,4);
  for(const run of Object.values(report.runs)){
    const samples = [...run.samples].sort((a,b)=>a-b);
    assert.ok(samples.length>=3 && samples.every(v=>Number.isFinite(v)&&v>0));
    assert.equal(run.median,(samples[Math.floor((samples.length-1)/2)] + samples[Math.floor(samples.length/2)])/2);
    const parsed=analyse(JSON.stringify(run.plan));
    assert.equal(parsed.execution,run.samples[0]);
    assert.equal(parsed.nodes[0].rows,report.groups);
  }
  assert.deepEqual(Object.values(report.residuals).map(Number),[0,0,0,0.04,0,0.01,0]);
});

test("baseline identifies two correlated scans that disappear after indexing",()=>{
  const baseline=analyse(JSON.stringify(report.runs.legacy.plan));
  const repeated=baseline.findings.filter(f=>f.rule==="repeat");
  assert.deepEqual(repeated.map(f=>baseline.nodes[f.node-1].relation).sort(),["trade_legs","trade_valuations"]);
  assert.ok(repeated.some(f=>f.action.includes("valuation_date DESC")));
  assert.ok(repeated.some(f=>f.action.includes("counting legs")));
  for(const run of [report.runs.legacyIndexed,report.runs.rewrite,report.runs.rewriteIndexed]){
    assert.ok(!analyse(JSON.stringify(run.plan)).findings.some(f=>f.rule==="repeat"));
  }
});

test("plan inspector renders evidence, comparison and reconciliation independently",()=>{
  const html=renderToStaticMarkup(createElement(PlanInspector));
  for(const value of ["Baseline tree","Candidate tree","504 matched","11,744 scans","0.04","0.01","Review with local AI","Use my plans"])
    assert.ok(html.includes(value),value);
});

test("estimated plans keep cost distinct from time and never fabricate actuals",()=>{
  const result=analyse('{"Plan":{"Node Type":"Result","Total Cost":42}}');
  assert.equal(result.nodes[0].cost,42);
  assert.equal(result.nodes[0].time,undefined);
  assert.equal(result.execution,undefined);
  assert.deepEqual(result.findings,[]);
});

test("node totals multiply measured loops without multiplying row estimates",()=>{
  const result=plan({"Actual Loops":20,"Actual Total Time":2});
  assert.equal(result.nodes[0].time,40);
  assert.deepEqual(result.findings.map(f=>f.rule),["repeat"]);
});

const cases: [string,object,string[]][]=[
  ["ordinary scan",{},[]],
  ["unexecuted",{"Actual Loops":0,"Actual Rows":0,"Hash Batches":2},[]],
  ["tiny repeated scan",{"Actual Loops":5000,"Actual Total Time":0},[]],
  ["heavy loop",{"Actual Loops":10,"Actual Total Time":1},["repeat"]],
  ["selective",{"Rows Removed by Filter":1100},["selectivity"]],
  ["broad",{"Rows Removed by Filter":220},[]],
  ["date expression",{Filter:"to_char(trade_date, 'YYYY') = '2026'"},["expression"]],
  ["direct comparison",{Filter:"trade_date >= DATE '2026-01-01'"},[]],
  ["index scan",{"Node Type":"Index Scan","Actual Loops":200,"Actual Total Time":1},[]],
  ["underestimate",{"Actual Rows":500},["estimate"]],
  ["overestimate",{"Actual Rows":5},["estimate"]],
  ["zero actual",{"Actual Rows":0},["estimate"]],
  ["zero estimate",{"Plan Rows":0},["estimate"]],
  ["small cardinality",{"Plan Rows":1,"Actual Rows":9},[]],
  ["disk sort",{"Node Type":"Sort","Sort Space Type":"Disk"},["spill"]],
  ["external sort",{"Node Type":"Sort","Sort Method":"external merge"},["spill"]],
  ["memory sort",{"Node Type":"Sort","Sort Space Type":"Memory"},[]],
  ["multi-batch hash",{"Node Type":"Hash","Hash Batches":4},["hash"]],
  ["one batch",{"Node Type":"Hash","Hash Batches":1},[]],
];
for (const [name,fields,expected] of cases) test("plan rule · "+name,()=>assert.deepEqual(rules(fields),expected));

test("invalid and oversized plans fail closed",()=>{
  for(const text of ["","SELECT 1","[]","[{},{}]","null","{}",'{"Plan":null}'," ".repeat(maxBytes+1)])
    assert.throws(()=>analyse(text));
  for(const fields of [{"Actual Rows":-1},{"Plan Rows":"ten"},{Plans:{}},{"Node Type":""},{Plans:Array(500).fill(scan)}])
    assert.throws(()=>plan(fields));
  let deep:object=scan;
  for(let i=0;i<61;i++) deep={...scan,Plans:[deep]};
  assert.throws(()=>plan(deep),/60 levels/);
});

const sample=plan({"Relation Name":"secret_table", Filter:"private_literal", "Rows Removed by Filter":8000});
const signal=new AbortController().signal;
function provider(response:string,onClose:()=>void):LocalModel {
  return {availability:async()=>"available",create:async()=>({
    prompt:async prompt=>{
      assert.doesNotMatch(prompt,/secret_table|private_literal/);
      assert.match(prompt,/selectivity/);
      return response;
    },destroy:onClose
  })};
}

test("AI receives only metrics and selects a verified finding",async()=>{
  let closed=false;
  const result=await review(sample,provider('{"index":0,"reason":"Filtering may discard most of the input."}',()=>{closed=true;}),signal);
  assert.equal(result.finding,sample.findings[0]);
  assert.ok(closed);
});

test("unavailable AI does not start a download or modify results",async()=>{
  const previous=JSON.stringify(sample);
  await assert.rejects(review(sample,undefined,signal));
  await assert.rejects(review(sample,{availability:async()=>"downloadable",create:async()=>assert.fail()},signal),/installed/);
  assert.equal(JSON.stringify(sample),previous);
});

test("reject fabricated findings, numbers, markup and commands and release each session",async()=>{
  const responses=["garbage",'{"index":99,"reason":"Possible estimate error."}',
    ...["Run this command.","A total of 32 ms.","<b>bad advice</b>","DROP TABLE trades"].map(reason=>JSON.stringify({index:0,reason}))];
  let count=0;
  for(const response of responses) await assert.rejects(review(sample,provider(response,()=>count++),signal));
  assert.equal(count,responses.length);
});
