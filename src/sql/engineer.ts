import { z } from "zod";
import sql from "../../data/engineer-sql.json";
import { analyse } from "./analyse";
import type { LocalModel } from "./review";

export const labels = {
  legacy: "Original", rewrite: "Rewrite only",
  legacyIndexed: "Indexes only", rewriteIndexed: "Rewrite + indexes"
};
export type Strategy = keyof typeof labels;
export type Candidate = Exclude<Strategy,"legacy">;
export const strategies = Object.keys(labels) as Strategy[];
export const metrics = ["Trades","Legs","Notional","MTM (AUD)","Realised P&L (AUD)","Unrealised P&L (AUD)","DV01"];
const amount = z.string().regex(/^-?\d{1,22}(?:\.\d{1,2})?$/);
const key = z.string().min(1).max(120);
const run = z.object({
  rows:z.array(z.tuple([key,key,key,key,amount,amount,amount,amount,amount,amount,amount])).min(1).max(72),
  samples:z.array(z.number().positive().max(300000)).min(3).max(10),
  plan:z.record(z.string(),z.unknown()), median:z.number().positive()
});
const schema = z.object({
  scope:z.enum(["portfolio","aud"]), postgres:z.number().int().positive(), trades:z.union([z.literal(2000),z.literal(20000)]),
  groups:z.number().int().positive(), comparisons:z.number().int().positive(), sqlHash:z.string(),
  rollbackVerified:z.boolean(), totals:z.array(amount).length(7),
  runs:z.object({legacy:run,rewrite:run,legacyIndexed:run,rewriteIndexed:run})
});

function minor(value:string) {
  const [whole,fraction=""] = value.replace(/^-/,"").split(".");
  return BigInt(whole+fraction.padEnd(2,"0")) * BigInt(value.startsWith("-")?-1:1);
}
function decimal(n:bigint) {
  const digits = n.toString().replace(/^-/,"").padStart(3,"0");
  return (n<BigInt(0)?"-":"")+digits.slice(0,-2)+"."+digits.slice(-2);
}

export function investigate(input:unknown) {
  const parsed=schema.safeParse(input);
  if(!parsed.success) throw Error("Expected a complete measure.py report with four plans and exact group values.");
  const {scope,runs,groups,totals,comparisons,postgres,trades,sqlHash,rollbackVerified}=parsed.data;
  if(sqlHash!==sql[scope].hash || comparisons!==groups*7) throw Error("Report scope, SQL or comparison count does not match.");
  const baseline=new Map<string,bigint[]>();
  const results=strategies.map(id=>{
    const {rows,samples,median,plan}=runs[id];
    const sorted=[...samples].sort((a,b)=>a-b);
    const mid=Math.floor(samples.length/2);
    const measured=analyse(JSON.stringify(plan));
    if(samples.length!==runs.legacy.samples.length || samples[0]!==measured.execution ||
      median!==(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2) ||
      groups!==rows.length || measured.nodes[0].rows!==groups)
      throw Error("Timing or row count disagrees with the recorded plan.");
    const seen=new Set<string>();
    const sums=metrics.map(()=>BigInt(0));
    let mismatches=0;
    for(const row of rows) {
      const group=JSON.stringify(row.slice(0,4));
      if(seen.has(group)) throw Error("Duplicate financial group.");
      seen.add(group);
      const values=row.slice(4).map(minor);
      if(id==="legacy") baseline.set(group,values);
      const expected=baseline.get(group);
      if(!expected) throw Error("Group keys differ from the baseline.");
      values.forEach((v,i)=>{sums[i]+=v;if(v!==expected[i]) mismatches++;});
    }
    const differences=sums.map((v,i)=>decimal(v-minor(totals[i])));
    const scans=measured.findings.filter(f=>f.rule==="repeat").map(f=>measured.nodes[f.node-1])
      .filter(n=>["trade_valuations","trade_legs"].includes(n.relation))
      .map(n=>({relation:n.relation,loops:n.loops,time:n.time}));
    return {id,median,samples,mismatches,differences,scans,sums:sums.map(decimal)};
  });
  const candidates=results.slice(1).filter(r=>!r.mismatches && r.median<results[0].median && !r.scans.length);
  const fastest=[...candidates].sort((a,b)=>a.median-b.median)[0];
  return {scope,sqlHash,postgres,trades,groups,comparisons,totals,rollbackVerified,results,
    recommended:(fastest?.id ?? "rewrite") as Candidate, hasImprovement:!!fastest};
}
export type Investigation=ReturnType<typeof investigate>;

export function recommend(report:Investigation,id:Candidate=report.recommended) {
  const [original]=report.results;
  const selected=report.results.find(r=>r.id===id);
  if(!selected || selected.id==="legacy") throw Error("Unknown change.");
  const reasons:string[]=[];
  if(!original.scans.length) reasons.push("Repeated report scans were not confirmed.");
  if(selected.scans.length) reasons.push("Repeated scans remain.");
  if(selected.median>=original.median) reasons.push("No median improvement.");
  if(selected.mismatches) reasons.push("Grouped results differ.");
  if([original,selected].some(r=>r.differences.some(v=>v!=="0.00"))) reasons.push("Independent totals differ. Investigate rounding with Finance.");
  const indexed=id!=="rewrite";
  if(indexed && !report.rollbackVerified) reasons.push("Index removal was not verified.");
  const scripts=sql[report.scope];
  return {id,reasons,eligible:!reasons.length,ratio:original.median/selected.median,
    query:id==="legacyIndexed"?scripts.original:scripts.rewrite,
    deploy:indexed?scripts.deploy:null,rollback:indexed?scripts.rollback:null,
    restore:scripts.original,
    rollout:[
      "Confirm the exact scope, original SQL and baseline totals in staging.",
      ...(indexed?["Check index names are unused. Build concurrently outside a transaction and verify both indexes are valid."]:[]),
      ...(id!=="legacyIndexed"?["Switch the staging report to the grouped query."]:[]),
      "Repeat the timing and reconciliation checks. Stop on any variance or regression."
    ],
    recovery:[
      ...(id!=="legacyIndexed"?["Restore the original report query."]:[]),
      ...(indexed?["Remove only indexes created by this change, concurrently outside a transaction."]:[]),
      "Repeat the original report and verify all groups, totals and latency against baseline."
    ]};
}

export type Decision="approve"|"reject";
export function decide(report:Investigation,id:Candidate,action:Decision,note:string) {
  const proposal=recommend(report,id);
  if(action!=="approve" && action!=="reject") throw Error("Invalid decision.");
  if(action==="approve" && !proposal.eligible) throw Error("Approval blocked by evidence.");
  if(!note.trim() || note.length>500) throw Error("Supply a review reason.");
  return {action,note:note.trim(),at:new Date().toISOString(),scope:report.scope,id,sqlHash:report.sqlHash};
}

// The model may choose an experiment and a measured cause. It never supplies executable text.
export async function consult(report:Investigation,model:LocalModel|undefined,signal:AbortSignal) {
  const scans=report.results[0].scans;
  if(!scans.length || !model || await model.availability()!=="available") throw Error("No local model or scan evidence.");
  const options=report.results.slice(1).filter(r=>!r.mismatches && !r.scans.length && r.median<report.results[0].median);
  if(!options.length) throw Error("No supported improvement.");
  const session=await model.create({signal});
  try {
    const prompt="Choose the most expensive repeated scan and the best experiment for the EOD report. Prefer low median latency, then fewer changes. Rewrite groups latest valuations and leg counts once. Indexes support per-trade lookups. Select only from this evidence. "+JSON.stringify({
      scans,options:options.map(r=>({strategy:r.id,median:r.median}))
    });
    const answer=JSON.parse(await session.prompt(prompt,{signal,responseConstraint:{
      type:"object",additionalProperties:false,required:["relation","strategy"],properties:{
        relation:{type:"string",enum:[...new Set(scans.map(s=>s.relation))]},
        strategy:{type:"string",enum:options.map(o=>o.id)}
      }
    }}));
    if(!answer || Object.keys(answer).length!==2 || !scans.some(s=>s.relation===answer.relation) ||
      !options.some(o=>o.id===answer.strategy)) throw Error("Unverified proposal.");
    return {relation:answer.relation as string,id:answer.strategy as Candidate};
  } finally {session.destroy();}
}
