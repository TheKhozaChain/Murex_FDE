"""Local-only optimisation loop and portable evidence packet."""
import argparse
import hashlib
import html
import json
import math
import os
from pathlib import Path
from statistics import median
import sys
import time
from uuid import uuid4

from enterprise import LEVELS, source, perturb, reference as reference_sql, enforce
from lab import SCOPES, ROOT, cluster, controls, experiment, measure, reconcile, report, seed
from proposals import OutputLimit, propose, compile_change, validate

OUTPUT = ROOT / 'outputs' / 'autonomous'


def write(path, text):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(text)
    tmp.replace(path)


def publish(folder, state):
    state['elapsed_seconds'] = round(time.monotonic()-state['_start'],2)
    data = {k:v for k,v in state.items() if not k.startswith('_')}
    raw = json.dumps(data,indent=2,allow_nan=False)
    write(folder/'evidence.json',raw)
    esc = lambda v:html.escape(str(v))
    rows = ''
    cards = ''
    for item in [state.get('baseline')]+state['attempts']:
        if not item:
            continue
        reason = item.get('reason','Original report and independent totals')
        details = {k:item[k] for k in ('plan','samples_ms','indexes','sql','rejected_sql_preview','rollback','delta_counts_and_cents') if k in item}
        cards += f"""<details><summary>{esc(item['id'])} · {esc(reason)}</summary><pre>{esc(json.dumps(details,indent=2))}</pre></details>"""
        rows += f"""<tr><td>{item['id']}</td><td>{esc(item.get('median_ms','—'))}</td>
        <td>{esc(item.get('speedup','—'))}</td><td>{esc(item['result'])}</td></tr>"""
    refresh = '<meta http-equiv="refresh" content="2">' if state['status']=='RUNNING' else ''
    write(folder/'index.html',f"""<!doctype html><meta charset=utf-8>{refresh}
    <meta name=viewport content="width=device-width,initial-scale=1"><title>SQL investigation</title>
    <style>body{{font:16px system-ui;margin:5vw auto;padding:0 4vw;max-width:960px;background:#101d2a;color:#eaf4ff}}
    small,a,h2{{color:#69e5cb}}details{{padding:14px 0;border-top:1px solid #365064}}summary{{cursor:pointer;overflow-wrap:anywhere}}table{{width:100%;border-collapse:collapse}}td,th{{text-align:left;padding:12px;border-bottom:1px solid #365064}}
    pre{{white-space:pre-wrap;overflow-wrap:anywhere;background:#192d41;padding:18px}}h1{{font-size:clamp(24px,4vw,42px)}}</style>
    <small>MUREX FDE &nbsp; / &nbsp; SQL ENGINEER &nbsp; / &nbsp; SYNTHETIC LAB</small>
    <h1>{esc(state['currency'])} · {esc(state['scope'])} · {esc(state['status'])}</h1>
    <p>{esc(state['engine'])} · {esc(state['provider'])} · {state['trades']:,} trades · Target ≤ {state['target_ms']} ms</p>
    <h2>{esc(state['stage'])}</h2><table><tr><th>Trial</th><th>Median ms</th><th>Speedup ×</th><th>Decision</th></tr>{rows}</table>
    <p>{state['elapsed_seconds']} seconds · {sum(state['tokens'].values())} tokens · Estimated USD {esc(state.get('usd','unpriced'))}</p>
    <h2>Evidence by trial</h2>{cards}
    <p>Human review required. No deployment authority.</p><details><summary>Plans, decisions and financial controls</summary><pre>{esc(raw)}</pre></details>""")


def investigate(args, folder, advisor=propose):
    folder.mkdir(parents=True,exist_ok=False)
    print('Live review:',folder/'index.html',flush=True)
    lite = args.engine=='sqlite'
    canonical = report(args.currency,args.date,args.engine,args.scope)
    case = getattr(args,'variant','')
    limit = LEVELS[case][-1] if case in LEVELS else 3
    original = source(canonical,case)
    if getattr(args, 'variant', '') == 'leg-notional':
        # Each synthetic trade has exactly one first leg with its full notional.
        # Require the alternate source to agree with the canonical report on both seeds.
        original = validate(canonical.replace('SUM(t.notional_amount)',
            'SUM((SELECT SUM(z.notional_amount) FROM trade_legs z WHERE z.trade_id = t.trade_id AND z.leg_number = 1))'), canonical)
    if args.report:
        original = validate(args.report.read_text().strip().removesuffix(';'),canonical)
    state = dict(_start=time.monotonic(),status='RUNNING',stage='Preparing disposable database',
                 engine=args.engine,provider=args.provider,model=args.model,trades=args.trades,
                 seed=args.seed,scope=args.scope,date=args.date,currency=args.currency,target_ms=args.target_ms,
                 min_speedup=args.speedup,original=original,attempts=[],tokens=dict(input=0,output=0))
    if hasattr(args,'trial'):
        state.update(trial=args.trial, effort=args.effort, max_output=args.max_output)
    def update(stage,status='RUNNING'):
        state.update(stage=stage,status=status)
        if args.provider=='offline':
            state['usd']=0
        elif args.input_price is not None and args.output_price is not None and all(state['tokens'].values()):
            state['usd']=round((state['tokens']['input']*args.input_price+
                                state['tokens']['output']*args.output_price)/1e6,6)
        publish(folder,state)
        print(status,stage,flush=True)
    update(state['stage'])
    try:
        with cluster(args.engine) as db:
            seed(db,args.trades,args.seed)
            perturb(db,case,False)
            update('Measuring original report')
            totals = controls(db,lite,args.currency,args.date,args.scope)
            with experiment(db,[],args.timeout_ms) as query:
                plan,times,cols,rows = measure(query,original,lite,args.samples)
            base,delta = reconcile(cols,rows,totals,lite)
            if original != canonical:
                with experiment(db,[],args.timeout_ms) as query:
                    reconcile(*query(canonical),totals,lite,base)
            state['baseline']=dict(id='Baseline',plan=plan,samples_ms=times,median_ms=median(times),
                                   result='Hold' if any(delta.values()) else 'Exact',groups=len(base),
                                   totals_counts_and_cents=totals,delta_counts_and_cents=delta)
            state['baseline']['rows_sha256'] = hashlib.sha256(
                json.dumps(list(base.items()),separators=(',',':')).encode()).hexdigest()
            context=dict(original=original,plan=plan,engine=args.engine,history=[],
                         baseline_ms=median(times),target_ms=args.target_ms,min_speedup=args.speedup)
            seen = {(original,())}
            if case in LEVELS:
                context['max_new_indexes'] = limit
                state.update(workload=case,max_new_indexes=limit)
            for attempt in range(1,args.attempts+1):
                update(f'Generating proposal {attempt}')
                item=dict(id=attempt,result='Pending',stage='SQL generation')
                state['attempts'].append(item)
                try:
                    started = time.monotonic()
                    try:
                        proposal=(reference_sql(original) if case in LEVELS and args.provider=='offline' and advisor is propose
                                  else advisor(args,context,state['tokens']))
                    finally:
                        item['proposal_seconds']=round(time.monotonic()-started,4)
                    if proposal is None:
                        state['attempts'].pop()
                        break
                    try:
                        item['stage']='SQL validation'
                        enforce(proposal,limit)
                        sql,ddl,undo = compile_change(proposal,original)
                    except ValueError:
                        # Retain bounded diagnostic text only. Never export it as an executable script.
                        if isinstance(proposal,dict) and isinstance(proposal.get('sql'),str):
                            item['rejected_sql_preview'] = proposal['sql'][:9000]
                        raise
                    item.update(sql=sql,indexes=ddl,rollback=undo,reason=proposal['reason'])
                    identity = sql,tuple(sorted(ddl))
                    if identity in seen:
                        raise ValueError('Duplicate candidate')
                    seen.add(identity)
                    item['stage']='Database execution'
                    update(f'Benchmarking proposal {attempt}')
                    with experiment(db,ddl,args.timeout_ms) as query:
                        current,samples,columns,results = measure(query,sql,lite,args.samples)
                    ms=median(samples)
                    speed=median(times)/max(ms,0.0001)
                    item.update(plan=current,samples_ms=samples,median_ms=ms,speedup=round(speed,3))
                    item['stage']='Financial reconciliation'
                    _,residual = reconcile(columns,results,totals,lite,base)
                    item.update(comparisons=len(base)*7,delta_counts_and_cents=residual)
                    if any(delta.values()) or any(residual.values()):
                        item['result']='Existing control mismatch'
                        break
                    if ms>args.target_ms or speed<args.speedup or ms>=median(times):
                        item['result']='Performance target missed'
                    else:
                        item['result']='Pending regression'
                        update('Checking fresh seed and rehearsing rollback')
                        with cluster(args.engine) as fresh:
                            seed(fresh,args.trades,args.seed+1)
                            perturb(fresh,case,True)
                            checks=controls(fresh,lite,args.currency,args.date,args.scope)
                            with experiment(fresh,[],args.timeout_ms) as query:
                                c,r=query(original)
                            reference,drift=reconcile(c,r,checks,lite)
                            if original != canonical:
                                with experiment(fresh,[],args.timeout_ms) as query:
                                    reconcile(*query(canonical),checks,lite,reference)
                            with experiment(fresh,ddl,args.timeout_ms) as query:
                                c,r=query(sql)
                            reconcile(c,r,checks,lite,reference)
                            if any(drift.values()):
                                raise ValueError('Independent regression totals differ')
                            item['stage']='Rollback'
                            cur=fresh.cursor()
                            for statement in ddl+undo:
                                cur.execute(statement)
                            with experiment(fresh,[],args.timeout_ms) as query:
                                c,r=query(original)
                            reconcile(c,r,checks,lite,reference)
                        item.update(result='Ready for human review',regression_seed=args.seed+1,
                                    rollback_verified=True)
                        break
                except OutputLimit:
                    item['result'] = 'Output token limit reached. Increase the token cap or lower effort.'
                    break
                except (ValueError,TypeError,KeyError,IndexError,ArithmeticError) as error:
                    item['result']='Rejected: '+str(error)[:180]
                except Exception as error:
                    if type(error).__module__.split('.')[0] not in ('sqlite3','psycopg2'):
                        raise
                    item['result']='Database rejection: '+str(error).splitlines()[0][:180]
                context['history'].append({k:v for k,v in item.items() if k != 'rejected_sql_preview'})
        if any(delta.values()):
            update('Escalate original financial discrepancies. Preserve report logic.','HOLD')
        elif state['attempts'] and state['attempts'][-1]['result']=='Ready for human review':
            item=state['attempts'][-1]
            for name,statements in [('candidate',item['indexes']+[item['sql']]),('rollback',item['rollback']+[original])]:
                write(folder/(name+'.sql'),';\n'.join(statements)+';\n')
            update('Exact results on two seeds. Review the scoped change.','REVIEW')
            digest=hashlib.sha256((folder/'evidence.json').read_bytes()).hexdigest()
            write(folder/'change.md',f"""# Staging review · {args.scope} · {args.currency} · {args.date}

Synthetic {args.engine} only. **Awaiting human approval**. No deployment performed.

Baseline {median(times)} ms. Candidate {item['median_ms']} ms. {item['comparisons']} exact comparisons.
Evidence SHA-256 `{digest}`. Inspect evidence.json and compare both scripts with that evidence.

1. Review the query, index cost, locks and scope. Record reviewer, reason and evidence hash.
2. In a fresh lab copy only, rehearse candidate.sql and verify keyed results and independent totals.
3. On any discrepancy or regression restore the original report and run rollback.sql in the lab.
4. Recheck original results. Escalate differences and withhold release.
""")
        else:
            update('No eligible change. Review attempt history.','HOLD')
        return state
    except BaseException as error:
        update('Stopped safely: '+type(error).__name__,'ERROR')
        raise


def parse(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--engine',choices=['sqlite','postgres'],default='sqlite')
    p.add_argument('--provider',choices=['offline','openai','anthropic','ollama'],default='offline')
    p.add_argument('--model')
    p.add_argument('--report',type=Path,help='Synthetic EOD SQL variant matching the selected engine and scope')
    p.add_argument('--currency',choices=['AUD','ALL','USD','JPY','NZD','GBP','EUR'],default='AUD')
    p.add_argument('--scope',choices=list(SCOPES),default='all')
    p.add_argument('--date',choices=['2026-11-27','2026-11-28','2026-11-30'],default='2026-11-30')
    p.add_argument('--trades',type=int,choices=[2000,20000],default=2000)
    p.add_argument('--seed',type=int,default=42)
    p.add_argument('--samples',type=int,choices=[1,3,5],default=3)
    p.add_argument('--attempts',type=int,choices=range(1,6),default=5)
    p.add_argument('--timeout-ms',type=int,default=90000)
    p.add_argument('--target-ms',type=float,default=2000)
    p.add_argument('--speedup',type=float,default=2)
    p.add_argument('--input-price',type=float)
    p.add_argument('--output-price',type=float)
    args=p.parse_args(argv)
    if args.report and args.provider in ('openai','anthropic'):
        p.error('Custom report input is local only')
    if args.provider!='offline' and not args.model:
        p.error('Specify --model for live inference')
    if not 1<=args.timeout_ms<=180000 or not all(math.isfinite(x) and x>0 for x in (args.target_ms,args.speedup)):
        p.error('Invalid timeout, speedup or target')
    if any(x is not None and (not math.isfinite(x) or x<0) for x in (args.input_price,args.output_price)):
        p.error('Invalid pricing')
    return args


if __name__=='__main__':
    from preflight import check_single
    args=parse()
    check_single(args)
    state=investigate(args,OUTPUT/uuid4().hex[:12])
    sys.exit(0 if state['status']=='REVIEW' else 2)
