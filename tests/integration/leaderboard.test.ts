import assert from "node:assert/strict";
import test from "node:test";
import board from "../../data/sql-tournament.json";
import repeats from "../../data/sql-repeats.json";

test("published PostgreSQL timings cover only verified trials", () => {
  assert.equal(new Set(board.records.map(row => row.profile)).size, 6);
  for (const row of board.records) {
    if (!row.pass) {
      assert.equal(row.ms, null);
      assert.equal(row.comparisons, 0);
      continue;
    }
    assert.equal(row.comparisons, 504);
    assert.equal(row.samples.length, 3);
    assert.equal(row.ms, [...row.samples].sort((a,b) => a-b)[1]);
  }
});

test("repeat summaries preserve the portfolio hold and median per case", () => {
  assert.equal(repeats.length, 3);
  for (const row of repeats) {
    assert.equal(row.samples.length, 7);
    assert.equal(row.decision, row.case === "portfolio" ? "HOLD" : "REVIEW");
    assert.equal(row.median, [...row.samples].sort((a,b) => a-b)[3]);
    assert.ok(row.bounds[0] <= row.median && row.median <= row.bounds[1]);
  }
});

import replay from "../../data/mini-replay.json";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

test("Mini replays stay linked to the failed original and saved SQL", () => {
  const mini = board.records.find(row => row.profile === "mini");
  assert.equal(mini?.pass, false);
  assert.equal(mini?.sha256, replay.originalEvidence);
  assert.deepEqual(replay.attempts.map(r => r.attempt), [1,2,3]);
  for (const row of replay.attempts) {
    const sql = readFileSync(`database-performance-lab/autonomous/mini/${row.attempt}.sql`);
    assert.equal(createHash("sha256").update(sql).digest("hex"), row.sqlHash);
    assert.ok(row.passed && row.comparisons === 504 && row.ms <= 2000);
    assert.equal(row.ms, [...row.samples].sort((a,b) => a-b)[1]);
    assert.ok(row.gain >= 50 && Math.abs(row.gain - row.baseline / row.ms) < 0.001);
  }
});

import enterprise from "../../data/enterprise.json";

test("enterprise reference evidence matches the four index limits and timing gates", () => {
  assert.deepEqual(enterprise.results.map(r=>r.cap),[3,1,0,0]);
  assert.deepEqual(enterprise.results.map(r=>r.case),["l1-exposure","l2-notional","l3-asof","l4-sparse"]);
  for (const row of enterprise.results) {
    assert.ok(row.checks>0 && row.checks%7===0 && row.rollback);
    assert.equal(row.samples.length,3);
    assert.equal(row.ms,[...row.samples].sort((a,b)=>a-b)[1]);
    assert.ok(row.ms<=enterprise.targetMs && row.gain>=enterprise.speedup);
    assert.ok(Math.abs(row.baseline/row.ms-row.gain)<0.001);
  }
});

import pilot from "../../data/enterprise-live.json";

test("V4.3 keeps the 20 model trials separate from reference and recovery runs", () => {
  const cloud = pilot.rows.filter(r=>r.profile!=="offline");
  assert.equal(cloud.length,20);
  assert.equal(cloud.filter(r=>r.passed).length,18);
  assert.equal(new Set(pilot.rows.map(r=>r.sha256)).size,24);
  assert.equal(Math.round(cloud.reduce((total,r)=>total+r.usd,0)*1e8),97242525);
  assert.equal(pilot.usd,0.97242525);
  for (const r of pilot.rows) {
    assert.match(r.sha256,/^[0-9a-f]{64}$/);
    if(r.ms!==null) {
      assert.equal([...r.samples].sort((a,b)=>a-b)[1],r.ms);
      assert.ok(Math.abs(r.baseline/r.ms-(r.gain??0))<.001);
    }
    if(r.passed) assert.ok(r.checks>0 && (r.gain??0)>=2);
  }
  for(const profile of ["offline","sonnet","astra","fable","mini","opus"]){
    assert.deepEqual(pilot.rows.filter(r=>r.profile===profile).map(r=>r.case),enterprise.results.map(r=>r.case));
  }
  assert.deepEqual(cloud.filter(r=>!r.passed).map(r=>[r.profile,r.case,r.ms,r.checks]),
    [["mini","l2-notional",null,0],["opus","l4-sparse",48.6534,336]]);
});

import recovery from "../../data/enterprise-recovery.json";

test("live feedback retries link to both original failures and preserve first-pass scores", () => {
  const failed=pilot.rows.filter(r=>!r.passed);
  assert.deepEqual(recovery.rows.map(r=>r.originalSha256),failed.map(r=>r.sha256));
  const [mini,opus]=recovery.rows;
  assert.equal(mini.profile,"mini");
  assert.match(mini.detail,/at most 1 new index/);
  assert.ok(!mini.passed && mini.ms===null && mini.samples.length===0 && mini.checks===0);
  assert.equal(opus.profile,"opus");
  assert.ok(opus.passed && opus.rollback && opus.secondSeed===812 && opus.checks===336);
  assert.equal(opus.ms,[...opus.samples].sort((a,b)=>a-b)[1]);
  assert.equal(Number((opus.baseline/opus.ms!).toFixed(3)),opus.gain);
  assert.equal(Math.round((mini.usd+opus.usd)*1e6),89430);
  assert.equal(recovery.usd,0.08943);
  assert.equal((pilot.usd+recovery.usd).toFixed(5),"1.06186");
});
