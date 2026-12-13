import type { InvestigationRun } from "../domain/models";

export function caseState(run: InvestigationRun | null) {
  if (!run) return { label: "Not started", tone: "slate" };
  if (run.status === "resolved") return { label: "Resolved", tone: "green" };
  if (run.status === "requires_escalation") return { label: "Escalated", tone: "red" };
  if (run.status === "running") return { label: "Investigating", tone: "blue" };
  if (run.approval?.decision === "rejected") return { label: "Rejected", tone: "red" };
  if (run.approval?.scope === "escalation_disposition") return { label: "Escalation recorded", tone: "amber" };
  if (run.status === "failed_closed") return { label: "Blocked by policy", tone: "red" };
  if (run.approval) return run.incidentId === "HVB-2829"
    ? { label: "Explanation approved", tone: "green" }
    : { label: "Recovery approved", tone: "blue" };
  return { label: "Awaiting review", tone: "amber" };
}

// Plain text, with an explicit field list. Keep internal metadata and raw tool payloads out.
export function handover(run: InvestigationRun) {
  const { recommendation, approval, remediation, policyDecision } = run;
  return [
    "Murex FDE Workbench · Synthetic incident handover",
    run.incidentId + " · " + caseState(run).label,
    "Run " + run.id + " · Started " + run.startedAt,
    "No production connectivity. All actions are simulated.",
    "",
    "INITIAL ASSESSMENT",
    recommendation ? "Version " + recommendation.version + " · " + recommendation.analystSummary : "No recommendation available.",
    "Policy at review: " + (policyDecision?.result ?? "pending"),
    "Citation validation: " + (!run.citationValidation ? "pending" : run.citationValidation.valid ? "passed" : "failed"),
    ...(recommendation ? ["Proposed: " + recommendation.recommendedNextAction, "Escalation: " + recommendation.escalationPath] : []),
    "",
    "DECISION AND OUTCOME",
    approval ? [approval.identity, approval.decision, approval.scope, "v" + approval.recommendationVersion, approval.decidedAt].join(" · ") : "No decision recorded.",
    ...(remediation ? [
      remediation.actionId + " · " + remediation.executionId,
      ...remediation.validation.map(v => [v.passed ? "PASS" : "FAIL", v.control, v.before + " → " + v.after, v.evidenceId].join(" · ")),
      remediation.resolution.outcome + " · " + remediation.resolution.detail,
    ] : ["No recovery executed."]),
    "",
    "EVIDENCE AND GUIDANCE",
    ...run.evidence.map(item => [item.id, item.detail, item.source, item.observedAt].join(" · ")),
    ...run.retrievedDocuments.map(doc => [doc.documentId, doc.title, "v" + doc.version, doc.trust].join(" · ")),
    "",
    "ACTIVITY",
    ...run.auditEvents.map(event => [event.sequence, event.occurredAt, event.eventType, event.summary].join(" · ")),
    "",
  ].join("\n");
}
