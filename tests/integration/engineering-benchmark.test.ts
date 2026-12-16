import test from "node:test";
import assert from "node:assert/strict";
import {models,results,monthlyCost} from "../../src/evaluation/engineering-benchmark";

test("report reconciles model costs and recoveries separately from the SQL reference",()=>{
  assert.equal(results.length,6);
  assert.equal(models.length,5);
  assert.equal(models.reduce((sum,r)=>sum+r.passes,0),18);
  assert.equal(models.reduce((sum,r)=>sum+r.final,0),19);
  assert.equal(models.reduce((sum,r)=>sum+r.initial+r.extra,0).toFixed(8),"1.06185525");
  assert.deepEqual(models.filter(r=>r.gain!==null).map(r=>r.profile),["sonnet","astra","fable"]);
  assert.equal(models.find(r=>r.profile==="astra")?.gain,10.903);
  assert.equal(models.find(r=>r.profile==="sonnet")?.seconds,14.07);
});

test("scenario costs include failures and only add retries on request",()=>{
  const opus=models.find(r=>r.profile==="opus")!;
  assert.equal(monthlyCost(opus,10000,false).toFixed(2),"613.00");
  assert.equal(monthlyCost(opus,10000,true).toFixed(2),"826.96");
  assert.equal(monthlyCost(models[0],10000,true).toFixed(2),"43.51");
});
