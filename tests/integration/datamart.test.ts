import assert from "node:assert/strict";
import test from "node:test";
import {advance,cases,deadline,forecast,handover,inspect,permitted,start,total,type State} from "../../src/datamart/engine";

const approve=(s:State)=>advance(s,{action:"approve",reason:"Close source verified"});
const repair=(s:State)=>advance(approve(s),{action:"execute"});

for(const [id,title] of cases.slice(0,4)){
  test(title+" requires a scoped recovery and separate release",()=>{
    const s=start(id);
    const {books,breaks}=inspect(s.source,s.mart);
    assert.equal(books.length,1);
    assert.equal(breaks.length,{"DM-501":18,"DM-502":6,"DM-503":12,"DM-504":2}[id as "DM-501"|"DM-502"|"DM-503"|"DM-504"]);
    assert.throws(()=>advance(s,{action:"execute"}));
    assert.throws(()=>advance(approve(s),{action:"release"}));
    const fixed=repair(s);
    assert.equal(fixed.phase,"Verified");
    assert.ok(inspect(fixed.source,fixed.mart).checks.every(c=>c.pass));
    assert.deepEqual(fixed.mart.filter(t=>t.book!==books[0]),s.mart.filter(t=>t.book!==books[0]));
    const released=advance(fixed,{action:"release"});
    assert.equal(released.minute,forecast(s));
    assert.equal(released.phase,"Released");
    assert.deepEqual(permitted(released),[]);
    assert.equal(handover(released).audit[3].detail,"Close source verified");
    assert.throws(()=>advance(released,{action:"release"}));
  });
}

test("offsetting errors evade aggregate checks and fail exact trade checks",()=>{
  const s=start("DM-504");
  assert.equal(total(s.source),total(s.mart));
  assert.deepEqual(inspect(s.source,s.mart).checks.filter(c=>!c.pass).map(c=>c.label),["Trade reconciliation"]);
});

test("incomplete source is quarantined even if the partial copies match",()=>{
  const s=start("DM-505");
  assert.deepEqual(s.source,s.mart);
  assert.equal(s.phase,"Escalated");
  assert.equal(forecast(s),null);
  assert.throws(()=>approve(s));
  assert.throws(()=>advance(s,{action:"release"}));
});

test("regression records failed evidence and restores pre-repair snapshot",()=>{
  const s=start("DM-506");
  const held=repair(s);
  assert.equal(held.phase,"Rolled back");
  assert.deepEqual(held.mart,s.mart);
  assert.equal(held.attempt!.actualTotal-held.attempt!.expectedTotal,1);
  assert.equal(handover(held).attempt?.breaks.length,1);
  assert.throws(()=>advance(held,{action:"release"}));
});

test("manual rollback restores duplicates and keeps the decision",()=>{
  const s=start("DM-502");
  const held=advance(repair(s),{action:"rollback",reason:"Control review requested"});
  assert.deepEqual(held.mart,s.mart);
  assert.equal(held.log.at(-1)?.detail,"Control review requested");
});

test("rejection and stale approvals cannot change a partition",()=>{
  const s=start("DM-501");
  assert.throws(()=>advance(s,{action:"approve",reason:"  "}));
  const rejected=advance(s,{action:"reject",reason:"Investigate upstream"});
  assert.throws(()=>advance(rejected,{action:"execute"}));
  const approved=approve(s);
  approved.mart[0].cents+=1;
  assert.throws(()=>advance(approved,{action:"execute"}));
  const changed=approve(start("DM-501"));
  changed.source[0].cents++;
  changed.source[1].cents--;
  assert.throws(()=>advance(changed,{action:"execute"}));
});

test("late forecasts and delay never bypass approval or controls",()=>{
  const late=start("DM-503");
  assert.equal(forecast(late),deadline+3);
  const delayed=advance(late,{action:"wait"});
  assert.equal(forecast(delayed),deadline+8);
  assert.throws(()=>advance(delayed,{action:"release"}));
  const fixed=repair(delayed);
  fixed.mart[0].cents++;
  assert.throws(()=>advance(fixed,{action:"release"}));
});
