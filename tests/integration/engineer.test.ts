import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {SqlEngineer} from "../../app/components/SqlEngineer";
import {consult,decide,investigate,recommend} from "../../src/sql/engineer";
import portfolio from "../../data/engineer-portfolio.json";
import aud from "../../data/engineer-aud.json";
import templates from "../../data/engineer-sql.json";

test("scope and SQL fingerprints match the exact lab inputs",()=>{
  for(const scope of ["portfolio","aud"] as const) {
    const inputs=["sql/exposure_report.sql","sql/exposure_report_new.sql","sql/control_totals.sql","migrations/deploy.sql","migrations/rollback.sql"].map(path=>{
      const text=readFileSync("database-performance-lab/"+path,"utf8");
      return scope==="portfolio"?text:text.replace("AND c.is_active = TRUE","AND c.is_active = TRUE AND t.currency = 'AUD'");
    });
    const {hash,...scripts}=templates[scope];
    assert.deepEqual(Object.values(scripts),inputs);
    assert.equal(hash,createHash("sha256").update(inputs.join("\0")).digest("hex"));
  }
});

test("full scope stays on hold even when every grouped result matches",()=>{
  const report=investigate(portfolio);
  assert.equal(report.comparisons,504);
  assert.ok(report.results.every(r=>!r.mismatches));
  assert.deepEqual(report.results[0].differences,["0.00","0.00","0.00","0.04","0.00","0.01","0.00"]);
  assert.equal(report.results[0].scans.length,2);
  for(const id of ["rewrite","legacyIndexed","rewriteIndexed"] as const) {
    assert.equal(recommend(report,id).eligible,false);
    assert.throws(()=>decide(report,id,"approve","override"),/blocked/);
  }
});

test("AUD staging requires explicit scoped approval and supports rejection",()=>{
  const report=investigate(aud);
  const proposal=recommend(report);
  assert.equal(proposal.id,"legacyIndexed");
  assert.equal(proposal.eligible,true);
  assert.match(proposal.rollback!,/DROP INDEX CONCURRENTLY/);
  assert.match(proposal.query,/currency = 'AUD'/);
  assert.equal(recommend(report,"rewrite").deploy,null);
  assert.match(recommend(report,"rewrite").query,/WITH leg_counts/);
  assert.throws(()=>decide(report,proposal.id,"approve","  "));
  for(const action of ["approve","reject"] as const) {
    const result=decide(report,proposal.id,action,"Reviewed controls");
    assert.equal(result.action,action);
    assert.equal(result.scope,"aud");
    assert.equal(result.sqlHash,aud.sqlHash);
  }
});

test("reject incomplete reports, duplicate keys, changed scope and fabricated timings",()=>{
  const changed=structuredClone(aud);
  changed.runs.rewrite.rows[1]=changed.runs.rewrite.rows[0];
  for(const input of [changed,{...aud,scope:"portfolio"},{...aud,totals:[]},{...aud,groups:2},{}])
    assert.throws(()=>investigate(input));
  const wrong=structuredClone(aud);
  wrong.runs.legacy.median=1;
  assert.throws(()=>investigate(wrong));
});

test("offsetting cents still block approval and imported summaries are recomputed",()=>{
  const wrong=structuredClone(aud);
  const rows=wrong.runs.legacyIndexed.rows;
  [rows[0][7],rows[1][7]]=[rows[1][7],rows[0][7]];
  const report=investigate(wrong);
  assert.equal(report.results[2].mismatches,2);
  assert.equal(recommend(report,"legacyIndexed").eligible,false);
  assert.equal(recommend(investigate({...aud,rollbackVerified:false}),"legacyIndexed").eligible,false);
  const changed=structuredClone(aud);
  changed.totals[3]="-1261815.39";
  assert.ok(!recommend(investigate(changed)).eligible);
});

test("local AI selects a measured experiment but cannot clear a financial hold",async()=>{
  const report=investigate(portfolio);
  let closed=0;
  const ask=(answer:unknown)=>consult(report,{availability:async()=>"available",create:async()=>({
    prompt:async prompt=>{
      assert.doesNotMatch(prompt,/SELECT |book_code|Banking|counterparty_sector/);
      return JSON.stringify(answer);
    },destroy:()=>{closed++}
  })},new AbortController().signal);
  const good={relation:"trade_legs",strategy:"rewrite"};
  const answer=await ask(good);
  assert.equal(answer.id,"rewrite");
  assert.equal(recommend(report,answer.id).eligible,false);
  for(const bad of [{...good,sql:"extra"},{...good,strategy:"legacy"},{...good,relation:"unknown"}])
    await assert.rejects(ask(bad));
  assert.equal(closed,4);
  await assert.rejects(consult(report,undefined,new AbortController().signal));
});

test("initial engineer review presents evidence, rollback and disabled approval",()=>{
  const html=renderToStaticMarkup(createElement(SqlEngineer));
  for(const text of ["Root cause","Proposed SQL rewrite","Isolated benchmark","Reconciliation","Rollback SQL","Hold"])
    assert.ok(html.includes(text));
  assert.match(html,/<button[^>]+disabled=""[^>]*>Request human approval/);
});
