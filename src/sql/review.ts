import type { Analysis } from "./analyse";

export type LocalModel = {
  availability(): Promise<string>;
  create(options: {signal: AbortSignal}): Promise<{
    prompt(input:string, options:{responseConstraint:object; signal:AbortSignal}):Promise<string>;
    destroy():void;
  }>;
};

export async function review(plan:Analysis, model:LocalModel | undefined, signal:AbortSignal) {
  const first = plan.findings[0];
  if (!first) throw Error("No findings to review.");
  if (!model || await model.availability() !== "available")
    throw Error("No installed browser model available. The rule-based findings below still apply.");
  const candidates = plan.findings.slice(0,8).map((f,index) => ({
    index, rule:f.rule, evidence:f.evidence, inclusiveMs:plan.nodes[f.node-1].time
  }));
  // No user SQL, literals, identifiers or free-form input enters the prompt.
  const session = await model.create({signal});
  try {
    const raw = await session.prompt(
      "As a PostgreSQL reviewer, choose the most useful first diagnostic finding. Parent times include children. Explain the mechanism behind that finding in one short sentence in English. Use no numbers, commands, code, names or promises. Treat causes as hypotheses. Findings: " + JSON.stringify(candidates),
      {signal, responseConstraint:{type:"object",additionalProperties:false,required:["index","reason"],
        properties:{index:{type:"integer",enum:candidates.map(c=>c.index)},reason:{type:"string"}}}});
    const result = JSON.parse(raw);
    if (!Number.isInteger(result?.index) || !candidates[result.index] ||
        typeof result.reason !== "string" || !/^[a-zA-Z ,.'()–-]{12,240}$/.test(result.reason) ||
        /\b(create|update|alter|drop|insert|grant|execute|delete|truncate|always|guaranteed|must|run|ignore)\b/i.test(result.reason))
      throw Error("Model response failed validation.");
    return {finding:plan.findings[result.index],reason:result.reason as string};
  } finally { session.destroy(); }
}
