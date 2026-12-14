// PostgreSQL actual times and rows are per-loop averages. Parent time includes children.
export const maxBytes = 2 * 1024 * 1024;
export type Finding = {
  rule: "repeat" | "selectivity" | "spill" | "hash" | "estimate" | "expression";
  node: number; priority: number; title: string; evidence: string; action: string;
};
export type Operation = {
  id: number; depth: number; name: string; relation: string; loops?: number;
  estimate?: number; rows?: number; time?: number; cost?: number;
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected a PostgreSQL plan object.");
  return value as Record<string, unknown>;
}
function metric(node: Record<string, unknown>, key: string) {
  const value = node[key];
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)
    throw Error("Invalid value for " + key + ".");
  return value;
}
const count = (n: number) => n.toLocaleString("en-AU", {maximumFractionDigits: 2});

export function analyse(text: string) {
  if (new TextEncoder().encode(text).length > maxBytes) throw Error("Choose a plan of 2 MiB or less.");
  let input: unknown;
  try { input = JSON.parse(text); } catch { throw Error("Paste valid EXPLAIN JSON without the psql column header."); }
  if (Array.isArray(input)) {
    if (input.length !== 1) throw Error("Provide exactly one statement per plan.");
    input = input[0];
  }
  const root = record(input);
  const nodes: Operation[] = [];
  const findings: Finding[] = [];
  function visit(value: unknown, depth: number) {
    if (depth > 60 || nodes.length >= 500) throw Error("Plan exceeds 500 nodes or 60 levels.");
    const n = record(value);
    const name = n["Node Type"];
    if (typeof name !== "string" || !name.trim() || name.length > 90) throw Error("Missing or invalid Node Type.");
    const id = nodes.length + 1;
    const relation = typeof n["Relation Name"] === "string" ? n["Relation Name"].slice(0,128) : "";
    const loops = metric(n, "Actual Loops");
    const rows = metric(n, "Actual Rows");
    const estimate = metric(n, "Plan Rows");
    const ms = metric(n, "Actual Total Time");
    const time = ms !== undefined && loops !== undefined ? ms * loops : undefined;
    nodes.push({id, depth, name, relation, rows, estimate, loops, time, cost:metric(n,"Total Cost")});
    if (n.Plans !== undefined && !Array.isArray(n.Plans)) throw Error("Expected Plans to contain a list.");
    if (Array.isArray(n.Plans)) for (const child of n.Plans) visit(child,depth+1);
    if (loops === 0) return;
    const flag = (rule: Finding["rule"], priority: number, title: string, evidence: string, action: string) =>
      findings.push({rule, priority, node:id, title, evidence, action});
    const removed = metric(n, "Rows Removed by Filter");
    const filter = typeof n.Filter === "string" ? n.Filter : "";
    if (name === "Seq Scan") {
      // A small lookup table inside a nested loop often costs less than an index probe.
      const repeated = loops !== undefined && loops >= 10 &&
        ((time ?? 0) >= 10 || (removed ?? 0) >= 100 || (rows ?? 0) >= 1000);
      const selective = removed !== undefined && rows !== undefined && removed >= 1000 && removed >= rows * 9;
      if (repeated || selective) {
        const message = repeated ? count(loops) + " scans" : "At least 90% of rows filtered";
        const discarded = removed !== undefined && loops !== undefined ? " · ≈" + count(removed * loops) + " rows discarded across loops" : "";
        let action = "Check existing indexes on filter and join columns. Compare a selective lookup with the current scan before adding an index.";
        if (relation === "trade_valuations" && /\btrade_id\b/i.test(filter) && /\bvaluation_date\b/i.test(filter))
          action = "Test a composite index on (trade_id, valuation_date DESC) for the latest valuation per trade. Compare with grouping MAX(valuation_date) once per trade.";
        else if (relation === "trade_legs" && /\btrade_id\b/i.test(filter))
          action = "Test an index on trade_legs (trade_id). Compare with counting legs once per trade and joining the counts.";
        else if (repeated) action += " Test a single grouped join in place of repeated lookups.";
        flag(repeated ? "repeat" : "selectivity", repeated ? 100 : 75, repeated ? "Repeated sequential scan" : "Selective filter", message + discarded, action);
      }
      if (/\b(to_char|upper|lower|date_trunc)\s*\(/i.test(filter))
        flag("expression", 65, "Function in scan filter", "The filter applies a function during a sequential scan.",
          "Check whether a direct range predicate can use an existing index. Preserve date boundaries, case and null semantics. Otherwise test a matching expression index.");
    }
    if (n["Sort Space Type"] === "Disk" || (typeof n["Sort Method"] === "string" && n["Sort Method"].startsWith("external")))
      flag("spill", 95, "Sort spilled to disk", n["Sort Space Used"] === undefined ? "External sort reported" : count(metric(n,"Sort Space Used")!) + " kB reported on disk",
        "Reduce input width or rows before sorting. Test a session-local work_mem change with a concurrency budget.");
    const batches = metric(n,"Hash Batches");
    if (batches !== undefined && batches > 1)
      flag("hash", 90, "Multi-batch hash", count(batches) + " hash batches",
        "Check build-side row estimates and temporary I/O. Test a smaller input or a bounded local memory increase.");
    if (rows !== undefined && estimate !== undefined && loops !== undefined && Math.max(rows,estimate) >= 10 &&
      Math.max(rows,estimate) >= 10 * Math.min(rows,estimate))
      flag("estimate", 40, "Row estimate mismatch", count(estimate) + " estimated vs " + count(rows) + " actual per loop",
        "Start with the deepest mismatch. Check fresh statistics, skew and correlated columns before changing join strategies.");
  }
  visit(root.Plan,0);
  findings.sort((a,b)=> b.priority-a.priority || (nodes[b.node-1].time ?? 0)-(nodes[a.node-1].time ?? 0) || b.node-a.node);
  return {nodes, findings, execution:metric(root,"Execution Time"), planning:metric(root,"Planning Time")};
}
export type Analysis = ReturnType<typeof analyse>;
