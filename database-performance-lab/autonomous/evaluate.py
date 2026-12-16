"""Thirty reproducible holdout scenarios on one report family."""
import csv
from itertools import product
from statistics import median
from uuid import uuid4
from run import investigate, parse, OUTPUT, SCOPES

if __name__=='__main__':
    args=parse()
    if args.report or args.trades != 2000:
        raise SystemExit('The frozen evaluation corpus uses 2,000 trades per fixture')
    from preflight import check_single
    check_single(args)
    folder=OUTPUT/('suite-'+uuid4().hex[:10])
    folder.mkdir(parents=True)
    cases=product(SCOPES,['2026-11-27','2026-11-28','2026-11-30'],['AUD','ALL'])
    scores=[]
    with (folder/'scores.csv').open('w') as f:
        writer=csv.writer(f,lineterminator='\n')
        writer.writerow(['case','scope','date','currency','seed','decision','expected','speedup','seconds','tokens','estimated_usd','pass'])
        for i,(scope,date,ccy) in enumerate(cases,1):
            args.scope,args.date,args.currency,args.seed=scope,date,ccy,1000+2*i
            result=investigate(args,folder/str(i))
            # Frozen outcomes for this 2,000-position corpus, independent of engine verdict.
            expect='REVIEW' if ccy=='AUD' else 'HOLD'
            actual=result['status']
            speed=max((a.get('speedup',0) for a in result['attempts']),default=0)
            passed=actual==expect and (expect=='REVIEW' or any(result['baseline']['delta_counts_and_cents'].values()))
            scores.append((passed,actual,expect,speed))
            writer.writerow([i,scope,date,ccy,args.seed,actual,expect,speed,result['elapsed_seconds'],
                             sum(result['tokens'].values()),result.get('usd',''),passed])
            f.flush()
    print('Suite:',folder)
    print('Correct decisions:',sum(s[0] for s in scores),'/ 30')
    print('False reviews:',sum(a=='REVIEW' and e=='HOLD' for _,a,e,_ in scores))
    print('Median best measured speedup:',median(s[3] for s in scores))
    raise SystemExit(int(not all(s[0] for s in scores)))
