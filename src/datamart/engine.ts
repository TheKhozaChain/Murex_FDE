/** Synthetic Sydney overnight close. All amounts are integer AUD cents. */
export const cases = [
  ["DM-501","Interrupted load"],
  ["DM-502","Duplicate trades"],
  ["DM-503","Stale valuations"],
  ["DM-504","Offsetting breaks"],
  ["DM-505","Late upstream feed"],
  ["DM-506","Recovery regression"],
] as const;
export type CaseId = typeof cases[number][0];
export const businessDate="2026-11-30";
export const deadline=420;
export const clock=(min:number)=>String(Math.floor(min/60)).padStart(2,"0")+":"+String(min%60).padStart(2,"0");
export type Trade={id:string;book:string;date:string;cents:number};
export const total=(rows:Trade[])=>rows.reduce((n,t)=>n+t.cents,0);
export const money=(cents:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(cents/100);
const complete=Array.from({length:240},(_,i)=>({
  id:"T"+(72001+i),book:i<120?"AUD-RATES":"AUD-FX",date:businessDate,cents:((i*7919)%50001-17000)*109+17,
}));
const manifest=new Map(complete.map(t=>[t.id,t]));
const expectedCount=complete.length;
const expectedTotal=total(complete);

function fixture(id:CaseId){
  const source=complete.map(t=>({...t}));
  let mart=source.map(t=>({...t}));
  if(id==="DM-501"||id==="DM-506") mart=mart.slice(0,222);
  if(id==="DM-502") mart.push(...mart.slice(24,30).map(t=>({...t})));
  if(id==="DM-503") mart.slice(88,100).forEach(t=>{t.date="2026-11-27";t.cents-=18375});
  if(id==="DM-504"){mart[128].cents+=1250000;mart[153].cents-=1250000}
  if(id==="DM-505"){source.splice(225);mart=mart.slice(0,225)}
  return {source,mart};
}

export function inspect(source:Trade[],mart:Trade[]){
  const valid=source.length===expectedCount && total(source)===expectedTotal &&
    new Set(source.map(t=>t.id)).size===expectedCount && source.every(t=>t.date===businessDate && manifest.get(t.id)?.book===t.book && manifest.get(t.id)?.cents===t.cents && Number.isSafeInteger(t.cents));
  const expected=new Map(source.map(t=>[t.id,t]));
  const seen=new Set<string>();
  const breaks:{id:string;book:string;issue:string;expected:number|null;actual:number|null}[]=[];
  for(const t of mart){
    const ref=expected.get(t.id);
    const issue=!ref?"Unexpected":seen.has(t.id)?"Duplicate":ref.book!==t.book?"Wrong book":
      ref.date!==t.date?"Stale date":ref.cents!==t.cents?"Amount":"";
    if(issue) breaks.push({id:t.id,book:t.book,issue,expected:ref?.cents??null,actual:t.cents});
    seen.add(t.id);
  }
  for(const t of source) if(!seen.has(t.id)) breaks.push({id:t.id,book:t.book,issue:"Missing",expected:t.cents,actual:null});
  const books=[...new Set(breaks.map(t=>t.book))];
  const checks=[
    {label:"Source manifest",pass:valid,detail:source.length+" / "+expectedCount+" trades"},
    {label:"Row count",pass:mart.length===expectedCount,detail:mart.length+" / "+expectedCount+" rows"},
    {label:"Unique keys",pass:seen.size===mart.length,detail:(mart.length-seen.size)+" extra copies"},
    {label:"Valuation date",pass:mart.every(t=>t.date===businessDate),detail:mart.filter(t=>t.date!==businessDate).length+" stale rows"},
    {label:"Net MTM",pass:total(mart)===expectedTotal,detail:money(total(mart)-expectedTotal)+" variance"},
    {label:"Trade reconciliation",pass:valid && !breaks.length,detail:valid?breaks.length+" exceptions":"Source incomplete"},
  ];
  const issue=breaks[0]?.issue;
  const cause=!valid?"The upstream extract does not match the close manifest.":!issue?"All close controls reconcile.":
    issue==="Missing"?"The load stopped before the final partition committed.":
    issue==="Duplicate"?"The retry appended keys already present in the mart.":
    issue==="Stale date"?"The load selected the previous valuation snapshot.":
    "Trade amounts diverge even though the net total balances.";
  return {checks,breaks,books,cause,valid,clean:checks.every(c=>c.pass),
    canRepair:valid && books.length===1 && !breaks.some(t=>["Unexpected","Wrong book"].includes(t.issue)),
    expectedTotal,actualTotal:total(mart),expectedCount};
}

type Phase="Review"|"Approved"|"Verified"|"Released"|"Escalated"|"Rolled back"|"Rejected";
export type Action="approve"|"reject"|"execute"|"rollback"|"release"|"wait";
export type Decision={action:Action;reason?:string};
export type State={id:CaseId;source:Trade[];mart:Trade[];original:Trade[];phase:Phase;minute:number;
  log:{time:string;event:string;detail:string}[];history:Decision[];attempt?:ReturnType<typeof inspect>};
export function start(id:CaseId):State{
  const {source,mart}=fixture(id);
  const result=inspect(source,mart);
  const minute=id==="DM-503"?411:398;
  const log=[
    {time:"06:10",event:"Extract",detail:source.length+" rows received against 240 expected."},
    {time:"06:22",event:"Datamart",detail:!result.valid?"Partial staging data quarantined.":id==="DM-502"?"Append retry completed after acknowledgement timeout.":id==="DM-503"?"Valuation cache returned 27 Nov for 12 trades.":id==="DM-504"?"Load completed. Net amount check passed.":"Worker disconnected during the AUD-FX load."},
    {time:clock(minute),event:"Control hold",detail:result.cause},
  ];
  return {id,source,mart,original:mart.map(t=>({...t})),minute,phase:result.canRepair?"Review":"Escalated",history:[],log};
}
export function forecast(s:State){
  if(["Escalated","Rejected","Rolled back"].includes(s.phase)) return null;
  return s.minute+({Review:12,Approved:10,Verified:2,Released:0,Rejected:0,Escalated:0,"Rolled back":0})[s.phase];
}
export function permitted(s:State):Action[]{
  const c=inspect(s.source,s.mart);
  if(s.phase==="Review") return c.canRepair?["approve","reject","wait"]:["reject"];
  if(s.phase==="Approved") return c.canRepair && JSON.stringify(s.mart)===JSON.stringify(s.original)?["execute","reject","wait"]:["reject"];
  if(s.phase==="Verified") return c.clean?["release","rollback","wait"]:["rollback"];
  return [];
}
export function advance(s:State,decision:Decision):State{
  const {action,reason}=decision;
  if(!permitted(s).includes(action)) throw new Error("Action unavailable at this stage");
  if(["approve","reject","rollback"].includes(action) && !reason?.trim()) throw new Error("Decision reason required");
  const next={...s,history:[...s.history,decision]};
  function record(event:string,detail:string){
    next.log=[...next.log,{time:clock(next.minute),event,detail}];
  }
  if(action==="wait"){next.minute+=5;record("Delay","Five simulated minutes elapsed.")}
  if(action==="approve"){next.phase="Approved";next.minute+=2;record("Approved",reason!.trim())}
  if(action==="reject"){next.phase="Rejected";record("Rejected",reason!.trim())}
  if(action==="execute"){
    const [book]=inspect(s.source,s.mart).books;
    const scope=s.source.filter(t=>t.book===book).map(t=>({...t}));
    if(s.id==="DM-506") scope[0].cents+=1;
    next.mart=[...s.mart.filter(t=>t.book!==book),...scope];
    next.minute+=8;
    record("Partition replaced",book+" · "+scope.length+" rows from the close snapshot.");
    next.attempt=inspect(next.source,next.mart);
    if(next.attempt.clean){
      next.phase="Verified";
      record("Verified","All six controls passed. Release decision required.");
    }else{
      next.phase="Rolled back";
      next.mart=s.original.map(t=>({...t}));
      record("Automatic rollback","Post-load checks failed. Original rows restored. Escalate to Datamart Support.");
    }
  }
  if(action==="rollback"){
    next.phase="Rolled back";next.mart=s.original.map(t=>({...t}));record("Manual rollback",reason!.trim());
  }
  if(action==="release"){
    next.phase="Released";next.minute+=2;
    record("Simulated release",next.minute>deadline?"Late release. Notify reporting owner.":"Released within SLA.");
  }
  return next;
}
export function handover(s:State){
  return {simulation:true,incident:s.id,businessDate,phase:s.phase,deadline:clock(deadline),time:clock(s.minute),
    before:inspect(s.source,s.original),attempt:s.attempt,current:inspect(s.source,s.mart),audit:s.log};
}
