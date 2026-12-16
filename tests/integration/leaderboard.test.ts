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
