import { spawnSync } from "node:child_process";
import { readFileSync,writeFileSync } from "node:fs";
import { investigate,labels,recommend } from "../src/sql/engineer";

const lab="database-performance-lab";
const evidence=lab+"/outputs/investigation.json";
const request=lab+"/outputs/review.json";
const args=process.argv.slice(2);
if(args.some(a=>!["--aud","--full"].includes(a))) throw Error("Use --aud and/or --full.");
const run=spawnSync(process.env.PYTHON || "python3",[
  lab+"/scripts/measure.py","--scale",args.includes("--full")?"small":"smoke",
  "--scope",args.includes("--aud")?"aud":"portfolio","--out",evidence
],{stdio:"inherit"});
if(run.error) throw run.error;
if(run.status!==0) process.exit(run.status??1);
const report=investigate(JSON.parse(readFileSync(evidence,"utf8")));
const proposal=recommend(report);
const status=proposal.eligible?"Awaiting human approval":"Hold";
writeFileSync(request,JSON.stringify({report,proposal,status,decision:null},null,2)+"\n");
for(const scan of report.results[0].scans) console.log(scan.relation,scan.loops,"sequential scans");
console.log(labels[proposal.id],proposal.ratio.toFixed(2)+"×",status,...proposal.reasons);
console.log("Review packet:",request,"\nImport in SQL engineer:",evidence);
if(!proposal.eligible) process.exitCode=2;
