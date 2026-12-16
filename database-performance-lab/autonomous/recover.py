"""Re-test only the two archived failures, preserving original first-pass scores."""
import argparse
import json
from uuid import uuid4

from archive_enterprise import ARCHIVE, FEEDBACK
from compare import failure_category, options, score, settings
from preflight import check_access
from proposals import propose
from run import OUTPUT, investigate, write
from tournament import Ledger, PROFILES


def classify(state, original):
    result = score(state,'REVIEW')
    if result['fingerprint']!=original['fingerprint']:
        return 'Baseline mismatch'
    if result['verdict']=='PASS':
        return 'Passed'
    return failure_category(result)


def recover(folder, repeats, budget, fallback=None, runner=investigate, advisor=propose):
    originals = [r for r in json.loads(ARCHIVE.read_text())['rows'] if not r['passed']]
    feedback = json.loads(FEEDBACK.read_text())
    opts = options(['--engine','postgres','--case','enterprise','--models','all','--attempts','1',
                    '--speedup','2','--budget-usd',str(budget)])
    ledger = Ledger(budget)
    folder.mkdir(parents=True, exist_ok=False)
    rows = []
    def save():
        write(folder/'recovery.json',json.dumps(dict(trials=rows,budget=ledger.snapshot()),indent=2))
    print('Recovery evidence',folder/'recovery.json',flush=True)
    for repeat in range(1,repeats+1):
        for orig in originals:
            case, owner = orig['case'], orig['profile']
            prefix = f'{case}-{repeat}'
            ref = settings(opts,case,'offline')
            ref.trial, ref.ledger = prefix+'-reference', ledger
            control = runner(ref,folder/ref.trial)
            row = dict(case=case, original=owner, repeat=repeat, original_usd=orig['usd'],
                       reference=classify(control,orig), attempts=[], outcome='Reference hold')
            rows.append(row)
            save()
            if row['reference']!='Passed':
                continue
            history = [feedback[owner]]
            for profile in [owner]+([fallback] if fallback else []):
                args = settings(opts,case,profile)
                if profile==owner and (args.model!=orig['model'] or args.max_output!=orig['tokens']):
                    raise ValueError('Archived model settings changed')
                args.ledger, args.trial = ledger, prefix+'-'+profile
                def retry(config, context, usage):
                    return advisor(config,dict(context,history=history),usage)
                try:
                    state = runner(args,folder/args.trial,advisor=retry)
                except Exception as error:
                    row.update(outcome='Stopped',error=type(error).__name__)
                    save()
                    raise
                status = classify(state,orig)
                item = state['attempts'][-1] if state['attempts'] else {}
                row['attempts'].append(dict(profile=profile,trial=args.trial,status=status,
                    ms=item.get('median_ms'),gain=item.get('speedup'),usd=state.get('usd')))
                row['additional_usd'] = round(sum(x['usd'] for x in row['attempts']),9) if all(
                    x['usd'] is not None for x in row['attempts']) else None
                row['outcome'] = ('Self-corrected' if profile==owner else 'Escalated pass') if status=='Passed' else status
                print(args.trial,row['outcome'],'additional USD',row['additional_usd'],flush=True)
                save()
                if status not in ('Performance target missed','SQL validation','SQL generation'):
                    break
                history.append({k:item[k] for k in ('result','median_ms','speedup','plan') if k in item})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--repeats',type=int,choices=range(1,6),default=1)
    parser.add_argument('--budget-usd',type=float,default=1)
    parser.add_argument('--escalate',choices=['sonnet','astra','fable'])
    args = parser.parse_args()
    if not 0<args.budget_usd<float('inf'):
        parser.error('Use a positive finite budget')
    selected = {}
    for name in ['mini','opus']+([args.escalate] if args.escalate else []):
        provider,model,*_ = PROFILES[name]
        selected.setdefault(provider,[]).append(model)
    print('Mini L2 and Opus L4 · 2,000 trades · maximum requests',
          2*args.repeats*(2 if args.escalate else 1),'· estimated budget USD',args.budget_usd)
    if not args.live:
        print('Preview only. Add --live to send synthetic SQL and failure feedback.')
        return 0
    if not check_access(selected):
        return 2
    rows = recover(OUTPUT/('recovery-'+uuid4().hex[:12]),args.repeats,args.budget_usd,args.escalate)
    return 0 if all(r['outcome'] in ('Self-corrected','Escalated pass') for r in rows) else 2


if __name__=='__main__':
    raise SystemExit(main())
