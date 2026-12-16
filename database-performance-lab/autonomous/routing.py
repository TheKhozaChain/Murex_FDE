"""Local benchmark history and cost-sensitive escalation for synthetic reports."""
from contextlib import closing
import json
import math
import random
import sqlite3
from statistics import median

from lab import ROOT

HISTORY = ROOT / 'outputs' / 'model-history.sqlite3'
SNAPSHOT = ROOT.parent / 'data' / 'sql-tournament.json'


def interval(values):
    """Percentile bootstrap on independent run medians, never on within-run samples."""
    if len(values) < 5:
        return None
    rng = random.Random(42)
    draws = sorted(median(rng.choices(values, k=len(values))) for _ in range(3000))
    return [round(draws[74],4), round(draws[2924],4)]


def history(engine, trades, db_path=None, batch=None):
    path = db_path or HISTORY
    path.parent.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(path,timeout=10)) as db, db:
        db.execute('''CREATE TABLE IF NOT EXISTS trials (
           run TEXT, trial TEXT, engine TEXT, trades INTEGER, workload TEXT, profile TEXT,
           model TEXT, passed INTEGER, usd REAL, elapsed REAL, speedup REAL,
           created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(run,trial))''')
        if batch:
            name, rows = batch
            for r in rows:
                if r['status'] not in ('REVIEW','HOLD') or r.get('detail')=='Inconsistent baseline':
                    continue
                db.execute('''INSERT OR IGNORE INTO trials
                   (run,trial,engine,trades,workload,profile,model,passed,usd,elapsed,speedup)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                   (name,r['path'],engine,trades,r['case'],r['profile'],r['model'],
                    int(r['verdict']=='PASS'),r.get('usd'),r['elapsed_s'],r['speedup']))
        db.row_factory = sqlite3.Row
        rows = [dict(r) for r in db.execute('''SELECT * FROM trials
            WHERE engine=? AND trades=? ORDER BY rowid DESC LIMIT 500''',(engine,trades))]
    if engine=='postgres' and trades==20000 and SNAPSHOT.exists():
        for r in json.loads(SNAPSHOT.read_text())['records']:
            rows.append(dict(profile=r['profile'], model=r['model'], workload='aud',
                             passed=int(r['pass']), usd=r['usd'], elapsed=r['seconds'], speedup=r['gain']))
    return rows


def priority(args, records):
    # Neutral prior for untested models. Sparse or unrelated evidence cannot certify a model.
    same = [r for r in records if r['model']==args.model and r['workload']==args.variant][:30]
    wins = sum(r['passed'] for r in same)
    reliability = (wins+1)/(len(same)+2)
    observed = [r['usd'] for r in same if r['usd'] is not None]
    forecast = (2000*args.input_price + min(2000,args.max_output)*args.output_price)/1e6
    price = median(observed) if observed else forecast
    # Extra correlated leg lookup and stringent targets favour verified success over price.
    complex_query = args.variant=='leg-notional' or args.speedup>=100
    capabilities = {'mini':0,'sonnet':1,'opus':2,'astra':2,'fable':2}
    tier = capabilities.get(args.profile,0)
    value = reliability * (1.6 if complex_query else 1) - math.log1p(price*50)*0.20
    if complex_query:
        value += 0.22*tier
    return dict(score=round(value,5), observations=len(same), passes=wins,
                estimated_call_usd=round(price,6), complex=complex_query)


def next_action(state, reference):
    if reference is not None and state['baseline']['rows_sha256'] != reference:
        return 'halt', 'Baseline changed between trials'
    if any(state['baseline']['delta_counts_and_cents'].values()):
        return 'halt', 'Independent totals differ. Escalate to a human.'
    if state['status']=='REVIEW':
        return 'review', 'Verified change ready for human review'
    if any('regression' in a['result'].lower() or 'amounts changed' in a['result'].lower()
           for a in state['attempts']):
        return 'halt', 'Review financial regression before retrying'
    return 'continue', 'No eligible change from this engineer'
