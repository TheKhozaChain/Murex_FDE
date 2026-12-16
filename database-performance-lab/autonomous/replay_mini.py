"""Replay the three saved synthetic SQL previews, without provider access or invented indexes."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from run import investigate, parse
from compare import score

FIXTURE = Path(__file__).with_name('mini')


def replay():
    rows = []
    for number in (1, 2, 3):
        sql = (FIXTURE / f'{number}.sql').read_text()
        if not 0 < len(sql) < 9000:
            raise ValueError('Missing or potentially truncated SQL')
        args = parse(['--engine','postgres','--trades','20000','--seed','42',
                      '--speedup','50','--target-ms','2000','--attempts','1'])
        with TemporaryDirectory() as tmp:
            state = investigate(args, Path(tmp)/'trial', lambda *_: dict(
                sql=sql, indexes=[], reason='Saved SQL only'))
        base = state['baseline']
        if base['rows_sha256'] != (FIXTURE/'baseline.sha256').read_text().strip():
            raise ValueError('Historical baseline mismatch')
        item = state['attempts'][0]
        result = score(state, 'REVIEW')
        rows.append(dict(attempt=number, sqlHash=hashlib.sha256(sql.encode()).hexdigest(),
                         baseline=base['median_ms'], samples=item.get('samples_ms',[]),
                         ms=item.get('median_ms'), gain=item.get('speedup'),
                         comparisons=item.get('comparisons',0), detail=item['result'],
                         passed=result['verdict']=='PASS'))
        print('MINI_RESULT', json.dumps(rows[-1]), flush=True)
    return rows


if __name__ == '__main__':
    replay()
