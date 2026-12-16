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
