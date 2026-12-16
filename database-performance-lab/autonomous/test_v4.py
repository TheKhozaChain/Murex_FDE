import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from compare import compare, options, settings
from lab import report
from proposals import validate
from routing import priority, history, interval


class RoutingTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.opts = options(['--live','--route','--models','mini,astra','--speedup','2'])

    def test_scoped_aliases(self):
        source = report('AUD','2026-11-30','postgres')
        sql = ('WITH latest_v AS (SELECT trade_id, MAX(valuation_date) AS latest_date '
               'FROM trade_valuations GROUP BY trade_id) SELECT latest_date FROM latest_v')
        self.assertEqual(validate(sql,source),sql)
        for bad in ['WITH latest AS (SELECT 1) SELECT * FROM other_schema.trades',
                    'WITH latest AS (SELECT 1) SELECT latest(trade_id) FROM trades',
                    'WITH x AS (SELECT * FROM unrelated) SELECT * FROM x',
                    'SELECT 1 AS harmless INTO trades']:
            with self.assertRaises(ValueError):
                validate(bad,source)

    def test_interval_and_priors(self):
        self.assertIsNone(interval([1,2,3,4]))
        self.assertEqual(interval([2]*7),[2,2])
        args = settings(self.opts,'aud','astra')
        samples = [dict(model=args.model,workload='aud',passed=1,usd=.02)]*5
        self.assertGreater(priority(args,samples)['score'],priority(args,[])['score'])
        self.assertTrue(priority(settings(self.opts,'leg-notional','astra'),[])['complex'])

    def test_escalate_until_success_then_stop(self):
        calls=[]
        def trial(args,folder):
            calls.append(args.profile)
            folder.mkdir()
            (folder/'evidence.json').write_text('{}')
            return dict(engine='sqlite',trades=2000,seed=42,date=args.date,scope='all',currency='AUD',
                        original='SELECT 1',min_speedup=2,target_ms=2000,provider=args.provider,
                        status='HOLD' if len(calls)==1 else 'REVIEW',tokens={'input':1,'output':1},
                        elapsed_seconds=1,usd=0,baseline=dict(rows_sha256='sample',groups=1,median_ms=5,
                        totals_counts_and_cents=[0],delta_counts_and_cents={'a':0}),
                        attempts=[dict(result='ok',comparisons=7,median_ms=1,speedup=5,rollback_verified=True,
                                       regression_seed=43,delta_counts_and_cents={'a':0})])
        with patch.dict(os.environ,OPENAI_API_KEY='test'),contextlib.redirect_stdout(io.StringIO()):
            data = compare(self.opts,self.root/'run',trial)
        self.assertEqual(calls,['offline','mini'])
        self.assertEqual(data['rows'][2]['status'],'Bypassed')
        db = self.root/'model-history.sqlite3'
        self.assertEqual(len(history('sqlite',2000,db,('run',data['rows']))),2)

    def test_portfolio_halts_without_model(self):
        self.opts.case='portfolio'
        with patch.dict(os.environ,OPENAI_API_KEY='test'),patch('urllib.request.build_opener') as http,contextlib.redirect_stdout(io.StringIO()):
            data=compare(self.opts,self.root/'hold')
        http.assert_not_called()
        self.assertEqual(data['status'],'Human review required')
        self.assertEqual(data['rows'][1]['status'],'Bypassed')
