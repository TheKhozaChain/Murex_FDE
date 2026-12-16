"""Export only verified numerical results and restricted synthetic retry inputs."""
import hashlib
import json
from pathlib import Path
from decimal import Decimal

from compare import score
from enterprise import LEVELS
from proposals import validate
from run import OUTPUT
from tournament import PROFILES

ARCHIVE = Path(__file__).resolve().parents[2]/'data'/'enterprise-live.json'
FEEDBACK = Path(__file__).with_name('retry-inputs.json')


def export(folder):
    data = json.loads((folder/'comparison.json').read_text(), parse_float=Decimal)
    requests = {e['trial']:e for e in data['budget']['requests']}
    if len(requests)!=20 or any(e['status']!='metered' for e in requests.values()):
        raise ValueError('Incomplete billing')
    rows, feedback, fingerprints = [], {}, {}
    for r in data['rows']:
        case, profile = r['case'], r['profile']
        trial = f'{case}-{profile}-1'
        if case not in LEVELS or profile not in ['offline',*PROFILES] or trial!=r['path']:
            raise ValueError('Unexpected trial')
        raw = (folder/trial/'evidence.json').read_bytes()
        if hashlib.sha256(raw).hexdigest()!=r['evidence_sha256']:
            raise ValueError('Evidence hash mismatch')
        state = json.loads(raw)
        result = score(state,'REVIEW')
        a, = state['attempts']
        fp = result['fingerprint']
        if (result['verdict']!=r['verdict'] or fp!=r['fingerprint'] or
                fp!=fingerprints.setdefault(case,fp) or state['engine']!='postgres' or
                state['trades']!=2000 or state['min_speedup']!=2 or state['target_ms']!=2000):
            raise ValueError('Inconsistent trial')
        paid = requests[trial]['estimated_usd'] if profile!='offline' else 0
        row = dict(case=case, profile=profile, model=r['model'], passed=result['verdict']=='PASS',
                   baseline=result['baseline_ms'], ms=a.get('median_ms'), gain=a.get('speedup'),
                   samples=a.get('samples_ms',[]), checks=a.get('comparisons',0),
                   seconds=result['elapsed_s'], usd=float(paid), effort=r['effort'], tokens=r['max_output'],
                   failure=r['failure_category'], sha256=r['evidence_sha256'], fingerprint=fp)
        rows.append(row)
        if not row['passed']:
            sql = a.get('sql') or a['rejected_sql_preview']
            feedback[profile] = dict(sql=validate(sql,state['original']),result=a['result'],
                                     median_ms=row['ms'],baseline_ms=row['baseline'],plan=a.get('plan',[]))
    if (len(rows)!=24 or len({(r['case'],r['profile']) for r in rows})!=24 or
            set(feedback)!={'mini','opus'}):
        raise ValueError('Unexpected pilot population')
    total = sum(e['estimated_usd'] for e in requests.values())
    if total!=data['budget']['accounted_usd']:
        raise ValueError('Unsettled cost')
    ARCHIVE.write_text(json.dumps(dict(usd=float(total),rows=rows),indent=2)+'\n')
    FEEDBACK.write_text(json.dumps(feedback,indent=2)+'\n')


if __name__=='__main__':
    export(OUTPUT/'compare-660d6ed79689')
