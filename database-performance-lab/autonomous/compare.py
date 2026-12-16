"""Compare SQL proposal sources against isolated copies of the same synthetic report."""
import argparse
import csv
import hashlib
import html
import io
import json
import math
from mac_keys import active_key
import sys
import urllib.error
from uuid import uuid4

from enterprise import LEVELS, breakdown
from preflight import check_access
from routing import history, priority, next_action, interval
from tournament import BudgetStop, Ledger, PROFILES, standings
from run import OUTPUT, investigate, parse, write

MODELS = {p[0]:p[1:] for p in (PROFILES['mini'], PROFILES['sonnet'])}
LABELS = {'offline': 'Offline', 'openai': 'OpenAI', 'anthropic': 'Claude'}
# Keep expected outcomes out of model prompts.
CASES = {
    'aud': ('AUD', 'all', '2026-11-30', 42, 'REVIEW'),
    'leg-notional': ('AUD', 'rates', '2026-11-28', 7331, 'REVIEW'),
    'portfolio': ('ALL', 'all', '2026-11-30', 42, 'HOLD'),
}


SUITE = list(CASES)
CASES.update({k:(*v[:4],'REVIEW') for k,v in LEVELS.items()})


def workloads(case):
    return SUITE if case=='suite' else list(LEVELS) if case=='enterprise' else [case]


def options(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--route', action='store_true', help='Stop at the first verified change or financial hold')
    parser.add_argument('--live', action='store_true', help='Enable paid OpenAI and Claude API calls')
    parser.add_argument('--check-only', action='store_true', help='Check API access without running the lab')
    parser.add_argument('--engine', choices=['sqlite', 'postgres'], default='sqlite')
    parser.add_argument('--case', choices=[*CASES, 'suite', 'enterprise'], default='aud')
    parser.add_argument('--trades', type=int, choices=[2000, 20000], default=2000)
    parser.add_argument('--attempts', type=int, choices=range(1, 6), default=3)
    parser.add_argument('--speedup', type=float, default=10)
    parser.add_argument('--target-ms', type=float, default=2000)
    for name, (model, _, _) in MODELS.items():
        parser.add_argument('--'+name+'-model', default=model)
        parser.add_argument('--'+name+'-rates', nargs=2, metavar=('INPUT', 'OUTPUT'), type=float)
    parser.add_argument('--models', default='mini,sonnet', help='all or comma-separated '+','.join(PROFILES))
    parser.add_argument('--repeats', type=int, choices=range(1,11), default=1)
    parser.add_argument('--budget-usd', type=float, default=1.0)
    parser.add_argument('--tokens', action='append', default=[], metavar='PROFILE=COUNT')
    parser.add_argument('--effort', action='append', default=[], metavar='PROFILE=LEVEL')
    opts = parser.parse_args(argv)
    if opts.case in [*LEVELS,'enterprise'] and (opts.route or opts.engine!='postgres'):
        parser.error('Enterprise comparison requires PostgreSQL and full trials without routing')
    if not math.isfinite(opts.budget_usd) or opts.budget_usd < 0:
        parser.error('Budget must be finite and nonnegative')
    opts.profiles = list(PROFILES) if opts.models=='all' else opts.models.split(',')
    if not set(opts.profiles)<=set(PROFILES) or len(opts.profiles)!=len(set(opts.profiles)):
        parser.error('Choose distinct model profiles from '+','.join(PROFILES))
    opts.limits, opts.efforts = {}, {}
    for kind, values, dest in [('tokens',opts.tokens,opts.limits), ('effort',opts.effort,opts.efforts)]:
        for spec in values:
            key, _, value = spec.partition('=')
            if key not in opts.profiles or key in dest:
                parser.error('Choose a selected profile once per setting')
            if kind=='tokens':
                if not value.isascii() or not value.isdigit() or len(value)>5 or not 256<=int(value)<=32000:
                    parser.error('Output tokens must be between 256 and 32000')
                value = int(value)
            elif value not in (['low','medium','high','xhigh']+(['none'] if key=='mini' else ['max'])):
                parser.error('Unsupported effort for '+key)
            dest[key] = value
    if not all(math.isfinite(x) and x > 0 for x in (opts.speedup, opts.target_ms)):
        parser.error('Positive finite targets required')
    for name in MODELS:
        rates = getattr(opts, name+'_rates')
        model = getattr(opts, name+'_model')
        if not model or model.startswith(('sk-', 'sk_')) or not model[0].isalnum():
            parser.error('Expected a model identifier')
        if rates and not all(math.isfinite(x) and x > 0 for x in rates):
            parser.error('Invalid rates')
    for key in ('mini','sonnet'):
        provider, default, *_ = PROFILES[key]
        if key in opts.profiles and getattr(opts, provider+'_model') != default:
            if not getattr(opts, provider+'_rates'):
                parser.error('Custom models require explicit --'+provider+'-rates for budget accounting')
            if key in opts.efforts:
                parser.error('Custom models use provider default effort')
    return opts


def credentials(opts):
    if not opts.check_only and (not opts.live or opts.budget_usd == 0):
        return True
    if not opts.check_only:
        print('Maximum generation requests:',
              len(opts.profiles) * opts.repeats * opts.attempts * len(workloads(opts.case)))
        print('Estimated spending limit USD', opts.budget_usd, 'Profiles:', ', '.join(opts.profiles))
    selected = {}
    for profile in opts.profiles:
        args = settings(opts, 'aud', profile)
        selected.setdefault(args.provider, []).append(args.model)
    return check_access(selected)


def settings(opts, case, profile):
    provider = 'offline' if profile=='offline' else PROFILES[profile][0]
    args = parse([])
    args.engine, args.trades, args.provider = opts.engine, opts.trades, provider
    args.target_ms, args.speedup, args.attempts = opts.target_ms, opts.speedup, opts.attempts
    args.currency, args.scope, args.date, args.seed, _ = CASES[case]
    args.variant = case
    args.profile = profile
    args.effort = opts.efforts.get(profile)
    args.max_output = opts.limits.get(profile, 4000) if profile!='offline' else None
    if profile!='offline':
        _, args.model, args.input_price, args.output_price = PROFILES[profile]
        if profile in ('mini','sonnet'):
            args.model = getattr(opts, provider+'_model')
            override = getattr(opts, provider+'_rates')
            if override:
                args.input_price, args.output_price = override
    return args


def fingerprint(state):
    base = state['baseline']
    inputs = [state[k] for k in ('engine','trades','seed','date','scope','currency',
                                 'original','min_speedup','target_ms')]
    inputs += [base['rows_sha256'], base['totals_counts_and_cents'], base['delta_counts_and_cents']]
    return hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()


def failure_category(row):
    if row.get('verdict') == 'PASS':
        return None
    status = row['status']
    if status == 'Budget stop' or row.get('detail') == 'Budget closed':
        return 'Budget exhausted'
    if status == 'Error':
        return 'API or infrastructure'
    if row.get('verdict') != 'FAIL':
        return None
    if row.get('detail') in ('Inconsistent baseline', 'Existing control mismatch'):
        return 'Baseline controls'
    if row.get('detail') == 'Performance target missed':
        return 'Performance target missed'
    if status == 'REVIEW':
        return 'Evidence verification'
    return row.get('stage') or 'SQL generation'


def score(state, expected):
    base = state['baseline']
    attempts = state['attempts']
    last = attempts[-1] if attempts else {}
    result = state['status']
    mismatch = any(base['delta_counts_and_cents'].values())
    valid = (last.get('comparisons') == 7 * base['groups'] and
             last.get('delta_counts_and_cents') == base['delta_counts_and_cents'])
    if result == 'REVIEW':
        valid = (valid and not mismatch and last.get('rollback_verified') and
                 last.get('regression_seed') == state['seed'] + 1 and
                 last['median_ms'] <= state['target_ms'] and
                 base['median_ms'] / max(last['median_ms'], 0.0001) >= state['min_speedup'])
    else:
        valid = valid and mismatch and last.get('result') == 'Existing control mismatch'
    passed = bool(valid and result == expected)
    tokens = state['tokens']
    priced = state['provider'] == 'offline' or (tokens['input'] and tokens['output'])
    return dict(status=result, stage=last.get('stage'), verdict='PASS' if passed else 'FAIL',
                decision_correct=result == expected, fingerprint=fingerprint(state),
                attempts=len(attempts), exact_trials=sum('comparisons' in a for a in attempts),
                baseline_ms=base['median_ms'], candidate_ms=last.get('median_ms'),
                speedup=last.get('speedup') if passed and result == 'REVIEW' else None,
                elapsed_s=state['elapsed_seconds'],
                proposal_s=round(sum(a.get('proposal_seconds', 0) for a in attempts), 4),
                input_tokens=tokens['input'], output_tokens=tokens['output'],
                usd=state.get('usd') if priced else None, detail=last.get('result','No proposal'))


def publish(folder, data):
    rows = data['rows']
    for row in rows:
        row['failure_category'] = failure_category(row)
    panel = ''
    enterprise = bool(rows and rows[0]['case'] in LEVELS)
    if enterprise:
        data['levels'] = breakdown(rows)
        cells = ''
        for level in data['levels']:
            cost = level['usd_per_pass']
            rate = f"{level['passed']}/{level['planned']}" if level['complete'] else 'Pending'
            reasons = ', '.join(level['failures']) or '—'
            cells += (f"<tr><td>{level['case']} · {level['cap']} allowed</td><td>{level['profile']}</td>"
                      f"<td>{level['completed']}/{level['planned']}</td><td>{rate}</td>"
                      f"<td>{cost if cost is not None else '—'}</td><td>{reasons}</td></tr>")
        panel = ('<h2>Enterprise benchmark</h2><p>Offline SQL verifies feasibility and is excluded from model rankings. '
                 'Review failed attempts before attributing a failure to a model.</p><section><table><thead><tr>'
                 '<th>Level · indexes</th><th>Profile</th><th>Complete</th><th>Passed</th>'
                 '<th>USD per pass</th><th>Failure categories</th></tr></thead><tbody>'+cells+'</tbody></table></section>')
    board = standings([r for r in rows if not enterprise or r['profile']!='offline'])
    data['leaderboard'] = board
    for rank in board:
        for case in {r['case'] for r in rows}:
            measured = [r['candidate_ms'] for r in rows if r['case']==case and
                        r['profile']==rank['profile'] and r.get('speedup')]
            if measured:
                rank[case+'_median_95pct_ms'] = interval(measured)
    keys = list(dict.fromkeys(k for rank in board for k in rank))
    export = io.StringIO()
    ranks = csv.DictWriter(export, keys, lineterminator='\n')
    ranks.writeheader()
    ranks.writerows(board)
    write(folder/'leaderboard.csv', export.getvalue())
    write(folder/'comparison.json', json.dumps(data, indent=2, allow_nan=False))
    stream = io.StringIO()
    writer = csv.DictWriter(stream, list(dict.fromkeys(k for r in rows for k in r)))
    writer.writeheader()
    for row in rows:
        writer.writerow({k: ("'"+v if isinstance(v,str) and v.startswith(('=', '+', '-', '@')) else v)
                         for k,v in row.items()})
    write(folder/'comparison.csv', stream.getvalue())
    board_html = ''
    for rank in board:
        def metric(value, column, suffix=''):
            if rank[value] is None:
                return '—'
            place = f'<small>Rank {rank[column]}</small>' if rank[column] else ''
            return f'{rank[value]}{suffix}{place}'
        cv = rank['worst_case_cv_pct']
        ranges = ' · '.join(f'{k.split("_median")[0]} {v[0]}–{v[1]} ms' for k,v in rank.items()
                          if k.endswith('_95pct_ms') and v)
        board_html += f'''<tr><td><b>{html.escape(rank['model'])}</b>
        <small>{rank['passed']} passed · {rank['completed']} of {rank['planned']} complete</small><small>{ranges}</small></td>
        <td>{metric('accuracy_pct','accuracy_rank','%')}</td><td>{metric('median_speedup','speed_rank','×')}</td>
        <td>{metric('median_seconds','latency_rank',' s')}</td><td>{metric('usd_per_pass','cost_rank')}</td>
        <td>{str(cv)+'%' if cv is not None else '—'}</td></tr>'''
    budget = data['budget']
    table = ''
    for row in rows:
        def field(key, suffix=''):
            value = row.get(key)
            return '—' if value is None else html.escape(str(value))+suffix
        label = LABELS[row['provider']]
        if (folder/row['path']/'index.html').exists():
            label = f'<a href="{row["path"]}/index.html">{label}</a>'
        table += f"""<tr><td><b>{label}</b><small>{field('model')} · Trial {field('repeat')}</small><small>{field('effort')} · {field('max_output',' tokens')}</small></td>
        <td>{field('case')}<small>Expected {field('expected')}</small></td>
        <td class="{row['verdict']}">{field('status')} · {field('verdict')}<small>{field('failure_category') if row['failure_category'] else ''}</small><small>{field('detail')}</small></td>
        <td>{field('exact_trials')} / {field('attempts')}</td>
        <td>{field('baseline_ms')} → {field('candidate_ms')}<small>{field('speedup','×')}</small></td>
        <td>{field('elapsed_s',' s')}<small>Proposal {field('proposal_s',' s')}</small></td>
        <td>{field('input_tokens')} / {field('output_tokens')}<small>USD {field('usd')}</small></td></tr>"""
    route_html = ''.join(f'<li>{html.escape(line)}</li>' for line in data.get('decisions',[]))
    refresh = '<meta http-equiv="refresh" content="3">' if data['status']=='Running' else ''
    write(folder/'index.html', f"""<!doctype html><html lang="en"><meta charset="utf-8">{refresh}
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>SQL benchmark | Murex FDE</title>
    <style>body{{background:#101d2a;color:#f0f6ff;font:16px/1.5 system-ui;margin:6vw auto;
    padding:0 4vw;max-width:1280px}}small{{display:block;color:#aec5db}}a,.PASS,header{{color:#66e4ca}}
    .FAIL{{color:#ffad8d}}table{{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}}
    td,th{{padding:16px 10px;text-align:left;border-bottom:1px solid #3b5166;vertical-align:top}}
    th{{background:#1b3044}}section{{overflow:auto}}h1{{margin:10px 0}}footer{{margin-top:24px}}</style>
    <header>MUREX FDE &nbsp; / &nbsp; SYNTHETIC SQL LAB</header><h1>{data['status']}</h1>
    <p>{data['engine']} · {data['trades']:,} trades · {data['samples']} samples per trial ·
    Target {data['speedup']}× and ≤ {data['target_ms']} ms · Up to {data['attempt_limit']} proposals</p>
    <ol>{route_html}</ol>{panel}<h2>Leaderboard</h2>
    <small>95% bootstrap intervals appear below a model after five successful repeats of a case.</small>
    <p>{sum(r['eligible'] for r in board)} of {len(board)} engineers completed all matched trials.
    Skipped providers have no score.</p>
    <p>USD {budget['accounted_usd']:.4f} metered or reserved of {budget['limit_usd']:.2f} ·
    {len(budget['requests'])} requests · {data['repeats']} run(s) per case</p>
    <section><table><thead><tr><th>Engineer</th><th>Accuracy</th><th>Query gain</th>
    <th>End to end</th><th>USD / pass</th><th>Timing CV</th></tr></thead><tbody>{board_html}</tbody></table></section>
    <p>Only complete entries qualify for accuracy. Other ranks require every check to pass.
    Timing CV is the largest standard deviation divided by the mean for repeated query medians within a case.</p>
    <h2>Trial evidence</h2>
    <section><table><thead><tr><th>Engineer</th><th>Case</th><th>Decision</th><th>Exact / tried</th>
    <th>Median query ms</th><th>Total time</th><th>Tokens in / out</th></tr></thead><tbody>{table}</tbody></table></section>
    <footer>Open an engineer to inspect the trial evidence. Exact counts keyed matches with the original.
    Speedups are shown only for verified reviews. A portfolio hold requires an independently confirmed discrepancy.
    USD estimates use standard token rates. A dash means unavailable.</footer>
    <p><a href="leaderboard.csv">Leaderboard CSV</a> · <a href="comparison.csv">Trials CSV</a> · <a href="comparison.json">JSON</a></p></html>""")


def compare(opts, folder, runner=investigate):
    folder.mkdir(parents=True, exist_ok=False)
    print('Comparison:', folder/'index.html', flush=True)
    cases = workloads(opts.case)
    rows = []
    data = dict(status='Running', engine=opts.engine, trades=opts.trades, samples=3,
                speedup=opts.speedup, target_ms=opts.target_ms, attempt_limit=opts.attempts, rows=rows)
    jobs = []
    records = history(opts.engine,opts.trades,folder.parent/'model-history.sqlite3') if opts.route else []
    data['decisions'] = []
    closed, references = {}, {}
    ledger = Ledger(opts.budget_usd)
    data.update(repeats=opts.repeats, budget=ledger.snapshot())
    for repeat in range(1, opts.repeats+1):
        # Rotate cloud order between trials. Each database is independently seeded.
        offset = (repeat-1) % len(opts.profiles)
        for case in cases:
            order = opts.profiles[offset:] + opts.profiles[:offset]
            if opts.route:
                order = sorted(order, key=lambda p: -priority(settings(opts,case,p),records)['score'])
            for profile in ['offline'] + order:
                args = settings(opts, case, profile)
                provider = args.provider
                if case in LEVELS and profile=='offline':
                    args.model = 'SQL reference'
                args.trial = f'{case}-{profile}-{repeat}'
                args.ledger = ledger
                row = dict(case=case, profile=profile, provider=provider, model=args.model or 'Plan rules',
                           expected=CASES[case][-1], path=args.trial, repeat=repeat,
                           effort=args.effort or 'default', max_output=args.max_output,
                           rates_usd_per_million=[args.input_price,args.output_price],
                           status='Queued', verdict='—')
                if case in LEVELS:
                    row['max_new_indexes'] = LEVELS[case][-1]
                if opts.route and profile!='offline':
                    row['routing'] = priority(args,records)
                rows.append(row)
                if provider != 'offline' and (not opts.live or not active_key(provider)):
                    row.update(status='Skipped', detail='Missing API key' if opts.live else 'Offline mode')
                else:
                    jobs.append((row,args))
    blocked = {}
    infeasible = set()
    for row,args in jobs:
        group_key = (row['repeat'],row['case'])
        if group_key in infeasible:
            row.update(status='Skipped',detail='Reference failed on this workload')
            continue
        if opts.route and group_key in closed:
            row.update(status='Bypassed',detail=closed[group_key][1])
            continue
        if args.provider!='offline' and (ledger.closed or ledger.used>=ledger.limit):
            row.update(status='Skipped', detail='Budget closed')
            continue
        if row['profile'] in blocked:
            row.update(status='Skipped', detail=blocked[row['profile']])
            continue
        data['budget'] = ledger.snapshot()
        print(f"Trial {args.trial} · {args.model or 'Offline'}", flush=True)
        row.update(status='Running')
        publish(folder,data)
        dest = folder/row['path']
        try:
            state = runner(args, dest)
            row.update(score(state, row['expected']))
            if row['case'] in LEVELS and row['profile']=='offline' and row['verdict']!='PASS':
                infeasible.add(group_key)
            row['evidence_sha256'] = hashlib.sha256((dest/'evidence.json').read_bytes()).hexdigest()
            if opts.route:
                action,reason = next_action(state,references.get(group_key))
                references.setdefault(group_key,state['baseline']['rows_sha256'])
                if action=='review' and row['verdict']!='PASS':
                    action,reason='halt','Evidence failed verification'
                data['decisions'].append(f"{args.trial} · {reason}")
                if action!='continue':
                    closed[group_key]=(action,reason)
        except Exception as error:
            if isinstance(error, BudgetStop):
                row.update(status='Budget stop', verdict='—', detail=str(error))
                blocked[row['profile']] = str(error)
            else:
                detail = f'HTTP {error.code}' if isinstance(error, urllib.error.HTTPError) else type(error).__name__
                row.update(status='Error', verdict='FAIL', detail=detail)
            if (dest/'evidence.json').exists():
                failed = json.loads((dest/'evidence.json').read_text())
                row.update(elapsed_s=failed['elapsed_seconds'], attempts=len(failed['attempts']),
                           input_tokens=failed['tokens']['input'], output_tokens=failed['tokens']['output'],
                           usd=failed.get('usd'))
            if isinstance(error, urllib.error.HTTPError) and error.code == 401:
                for profile in opts.profiles:
                    if PROFILES[profile][0] == args.provider:
                        blocked[profile] = 'Shared credential rejected · HTTP 401'
            elif isinstance(error, (urllib.error.URLError, TimeoutError)):
                blocked[row['profile']] = 'Provider unavailable · '+detail
            if args.provider == 'offline':
                data['status'] = 'Baseline failed'
                publish(folder,data)
                raise
        finally:
            data['budget'] = ledger.snapshot()
            publish(folder,data)
    for case in cases:
        group = [r for r in rows if r['case']==case and 'fingerprint' in r]
        if len({r['fingerprint'] for r in group}) > 1:
            for row in group:
                row.update(verdict='FAIL', detail='Inconsistent baseline', speedup=None)
    complete = all(r['status'] in ('HOLD','REVIEW') for r in rows)
    data['status'] = ('Comparison complete' if complete else
                      'Incomplete comparison' if opts.live else 'Offline benchmark')
    if opts.route:
        expected = len(cases)*opts.repeats
        data['status'] = ('Ready for review' if len(closed)==expected and
                          all(x[0]=='review' for x in closed.values()) else 'Human review required')
    history(opts.engine,opts.trades,folder.parent/'model-history.sqlite3',(folder.name,rows))
    publish(folder,data)
    for r in rows:
        print(r['path'], r['model'], r['status'], r['verdict'], r.get('detail',''))
    print('Leaderboard:', folder/'index.html')
    print('Estimated USD from reported usage:', round(sum(
        entry.get('estimated_usd', 0) for entry in data['budget']['requests']), 9))
    print('Unconfirmed reservations USD:', round(sum(
        entry['reserved_usd'] for entry in data['budget']['requests'] if entry['status']=='unconfirmed'), 9))
    return data


def main(argv=None):
    opts = options(argv)
    if not credentials(opts):
        return 2
    if opts.check_only:
        return 0
    result = compare(opts, OUTPUT/('compare-'+uuid4().hex[:12]))
    if opts.route:
        return 0 if result['status']=='Ready for review' else 2
    return int(any(r['verdict']=='FAIL' or (opts.live and r['status'] in ('Skipped','Budget stop')) for r in result['rows']))


if __name__ == '__main__':
    sys.exit(main())
