"""Verify the original V4.3 recovery run and export public metrics only."""
import hashlib
import json
from decimal import Decimal

from archive_enterprise import ARCHIVE
from recover import classify
from run import OUTPUT


def export(folder):
    raw = (folder/'recovery.json').read_bytes()
    run = json.loads(raw)
    originals = {r['profile']: r for r in json.loads(ARCHIVE.read_text())['rows'] if not r['passed']}
    requests = run['budget']['requests']
    rows = []
    for trial in run['trials']:
        profile = trial['original']
        original = originals.pop(profile)
        case = original['case']
        attempt, = trial['attempts']
        name = f'{case}-1-{profile}'
        request, = [r for r in requests if r['trial']==name]
        ref = json.loads((folder/f'{case}-1-reference'/'evidence.json').read_text())
        evidence = (folder/name/'evidence.json').read_bytes()
        state = json.loads(evidence)
        item, = state['attempts']
        status = classify(state, original)
        if not (trial['case']==case and trial['repeat']==1 and trial['original_usd']==original['usd']
                and trial['reference']==classify(ref, original)=='Passed'
                and state['model']==original['model'] and attempt['trial']==name
                and attempt['status']==status and status in ('Passed','SQL validation')
                and attempt['ms']==item.get('median_ms') and attempt['gain']==item.get('speedup')
                and request['status']=='metered' and request['estimated_usd']==trial['additional_usd']==state['usd']):
            raise ValueError('Recovery trial did not match the original workload or cost')
        rows.append(dict(case=case,profile=profile,passed=status=='Passed',detail=item['result'],
                         originalSha256=original['sha256'],sha256=hashlib.sha256(evidence).hexdigest(),
                         referenceSha256=hashlib.sha256((folder/f'{case}-1-reference'/'evidence.json').read_bytes()).hexdigest(),
                         baseline=state['baseline']['median_ms'], ms=item.get('median_ms'),
                         samples=item.get('samples_ms',[]), gain=item.get('speedup'),
                         checks=item.get('comparisons',0), rollback=item.get('rollback_verified',False),
                         secondSeed=item.get('regression_seed'), usd=state['usd']))
    total = sum(Decimal(str(r['usd'])) for r in rows)
    if originals or len(requests)!=2 or total!=Decimal(str(run['budget']['accounted_usd'])):
        raise ValueError('Incomplete recovery run')
    result = dict(usd=float(total),sha256=hashlib.sha256(raw).hexdigest(),rows=rows)
    ARCHIVE.with_name('enterprise-recovery.json').write_text(json.dumps(result,indent=2)+'\n')


if __name__=='__main__':
    export(OUTPUT/'recovery-ebb005253b66')
