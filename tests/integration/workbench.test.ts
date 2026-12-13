import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Home from "../../app/page";
import { CaseOverview } from "../../app/components/CaseOverview";
import { PerformanceLab } from "../../app/components/PerformanceLab";
import { incidents } from "../../app/data";
import { projectedValue } from "../../src/evaluation/value-model";
import { caseState, handover } from "../../src/investigation/case-summary";
import { decideApproval, executeSyntheticRemediation, runInvestigation } from "../../src/investigation/workflow";
import { MemoryInvestigationRepository } from "../../src/persistence/memory-repository";

test("initial render includes case navigation and an on-demand video", () => {
  const html = renderToStaticMarkup(createElement(Home));
  for (const text of ["Start investigation", "Navigate workbench", "SQL performance lab", "No production connectivity", "Watch case"]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /preload="none"/);
  const movie = readFileSync("public/media/fx-recovery.mp4");
  assert.ok(movie.length < 2_000_000);
  assert.equal(movie.toString("ascii", 4, 8), "ftyp");
  assert.match(html, /src="\/media\/fx-recovery.mp4"/);
});

test("snapshot matches the saved CSV reports, independent totals and recorded timings", () => {
  const generated = execFileSync("python3", ["database-performance-lab/scripts/snapshot.py"], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(generated), JSON.parse(readFileSync("data/lab-snapshot.json", "utf8")));
});

test("SQL comparison distinguishes exact group matches from independent rounding differences", () => {
  const html = renderToStaticMarkup(createElement(PerformanceLab));
  for (const text of ["86,901.912 ms", "57.427 ms", "219.824 ms", "117.719 ms", "504 exact matches", "+0.04", "+0.01"]) {
    assert.ok(html.includes(text), text);
  }
  assert.equal(html.match(/class="residual"/g)?.length, 2);
});

test("handover distinguishes human approval from deterministic release and excludes internal metadata", async () => {
  const repository = new MemoryInvestigationRepository();
  const run = await runInvestigation({ repository, incidentId: "HVB-2847" });
  assert.equal(caseState(run).label, "Awaiting review");
  const approved = await decideApproval({ repository, runId: run.id, decision: "approved" });
  assert.equal(caseState(approved).label, "Recovery approved");
  assert.match(handover(approved), /No recovery executed/);
  const done = await executeSyntheticRemediation({ repository, runId: run.id });
  done.auditEvents[0].metadata.privateField = "DO_NOT_EXPORT";
  assert.equal(caseState(done).label, "Resolved");
  assert.doesNotMatch(handover(done), /DO_NOT_EXPORT/);
  assert.match(handover(done), /HELD → RELEASED/);
  assert.match(handover(done), /demo.support.analyst · approved · recommendation · v1/);
  const html = renderToStaticMarkup(createElement(CaseOverview, { incident: incidents[0], run: done, openEvidence: () => {} }));
  assert.match(html, /5 \/ 5/);
  assert.match(html, /47 h before cutoff/);
  assert.doesNotMatch(html, /is on hold/);
});

test("failed validation takes precedence over earlier approval in the queue and handover", async () => {
  const repository = new MemoryInvestigationRepository();
  const run = await runInvestigation({ repository, incidentId: "HVB-2847" });
  await decideApproval({ repository, runId: run.id, decision: "approved" });
  const failed = await executeSyntheticRemediation({ repository, runId: run.id, simulationOutcome: "validation_failure" });
  assert.equal(caseState(failed).label, "Escalated");
  assert.match(handover(failed), /FAIL · Report distribution/);
  assert.doesNotMatch(handover(failed), /RELEASED after controls/);
});

test("explanations, policy blocks and rejections do not imply recovery approval", async () => {
  const repository = new MemoryInvestigationRepository();
  const pnl = await runInvestigation({ repository, incidentId: "HVB-2829" });
  const approved = await decideApproval({ repository, runId: pnl.id, decision: "approved" });
  assert.equal(caseState(approved).label, "Explanation approved");
  const blocked = await runInvestigation({ repository, incidentId: "HVB-2822" });
  assert.equal(caseState(blocked).label, "Blocked by policy");
  const rejected = await decideApproval({ repository, runId: blocked.id, decision: "rejected" });
  assert.equal(caseState(rejected).label, "Rejected");
});

test("capacity, realisation adjustment and annual cost reconcile for positive and negative scenarios", () => {
  const low = projectedValue(80, 20, 60);
  assert.ok(low.net < 0);
  for (const model of [low, projectedValue(180, 74, 92), projectedValue(320, 110, 140)]) {
    assert.equal(model.gross + model.adjustment - model.cost, model.net);
  }
  assert.equal(projectedValue(180, 74, 92).hours, 2664);
  assert.ok(projectedValue(180, 74, 100).net > projectedValue(180, 74, 92).net);
});
