"""Export a minimal public snapshot of the two verified historical AUD sessions."""
import hashlib
import json
from statistics import median
from pathlib import Path

from routing import SNAPSHOT
from run import OUTPUT
from compare import fingerprint, score
from lab import ROOT

SESSIONS = [('03897819c067', ('offline','mini','astra','fable')), ('2ac3c2e213c1', ('sonnet','opus'))]


def require(test):
    if not test:
        raise ValueError('Inconsistent or incomplete historical evidence')


def consolidate():
    records, signatures = [], set()
    for key, profiles in SESSIONS:
        path = OUTPUT/('compare-'+key)
        data = json.loads((path/'comparison.json').read_text())
        for profile in profiles:
            row, = [r for r in data['rows'] if r['profile']==profile]
            trial = path/('aud-'+profile+'-1')
            raw = (trial/'evidence.json').read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            e = json.loads(raw)
            require(digest==row['evidence_sha256'] and fingerprint(e)==row['fingerprint'])
            require(e['engine']=='postgres' and e['trades']==20000 and e['currency']=='AUD')
            signatures.add(fingerprint(e))
            a = e['attempts'][-1]
            ok = score(e,'REVIEW')['verdict']=='PASS'
            require(ok==(profile!='mini'))
            if ok:
                require(a['comparisons']==504 and median(a['samples_ms'])==a['median_ms'])
                require(digest in (trial/'change.md').read_text())
                for name,sql in [('candidate',a['indexes']+[a['sql']]),('rollback',a['rollback']+[e['original']])]:
                    require((trial/(name+'.sql')).read_text()==';\n'.join(sql)+';\n')
            records.append({'profile':profile, 'model':e['model'] or 'Offline rules',
                'session':'A' if key==SESSIONS[1][0] else 'B', 'pass':ok,
                'baseline':e['baseline']['median_ms'],'samples':a.get('samples_ms',[]),
                'ms':a.get('median_ms'),'gain':a.get('speedup'),'usd':row['usd'],
                'seconds':row['elapsed_s'],'proposal':row['proposal_s'],'attempts':len(e['attempts']),
                'tokens':sum(e['tokens'].values()),'comparisons':a.get('comparisons',0),
                'indexes':a.get('indexes',[]),'rewrite':ok and a['sql']!=e['original'],
                'rollback':bool(a.get('rollback_verified')), 'sha256':digest})
    require(len(signatures)==1)
    SNAPSHOT.write_text(json.dumps(dict(fingerprint=signatures.pop(),records=records),indent=2)+'\n')


if __name__=='__main__':
    consolidate()
