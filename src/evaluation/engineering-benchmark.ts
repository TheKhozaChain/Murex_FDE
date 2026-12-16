import pilot from "../../data/enterprise-live.json";
import recovery from "../../data/enterprise-recovery.json";

export const workloads = ["Book exposure","First-leg notional","Valuation cutoff","Missing legs"];
const labels: Record<string,string> = {mini:"GPT-5.4 Mini",sonnet:"Claude Sonnet 5.5",astra:"GPT-6.3 Astra",opus:"Claude Opus 5.5",fable:"Claude Fable 5.2",offline:"SQL reference"};
function median(values:number[]){
  const sorted=[...values].sort((a,b)=>a-b);
  return (sorted[1]+sorted[2])/2;
}
export const results = Object.entries(labels).map(([profile,name])=>{
  const trials=pilot.rows.filter(r=>r.profile===profile);
  const passes=trials.filter(r=>r.passed).length;
  const retries=recovery.rows.filter(r=>r.profile===profile);
  const initial=trials.reduce((total,r)=>total+r.usd,0);
  const extra=retries.reduce((total,r)=>total+r.usd,0);
  return {profile,name,trials,passes,initial,extra,final:passes+retries.filter(r=>r.passed).length,
    seconds:median(trials.map(r=>r.seconds)),
    gain:passes===4?median(trials.map(r=>r.gain!)):null};
});
export const models=results.filter(r=>r.profile!=="offline");
export function monthlyCost(r:typeof models[number],volume:number,retry:boolean){
  return (r.initial+(retry?r.extra:0))*volume/r.trials.length;
}
