import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab import report, cluster, experiment, seed, reconcile, METRICS, rounded
from proposals import validate, compile_change, propose, offline, discover, rewrite
from run import parse, investigate


class Engineer(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)/'trial'
        self.args=parse(['--samples','1'])
        self.sql=report('AUD','2026-11-30','sqlite')

    def run_case(self, advisor=propose):
        with contextlib.redirect_stdout(io.StringIO()):
            return investigate(self.args,self.folder,advisor)

    def test_sql_boundary(self):
        for s in ['delete from trades','select 1; select 2','select pg_sleep(2)',
                  'select load_extension(1)','select * from sqlite_master',
                  'select * into t from trades','select 1 -- hidden','with x as (update trades) select 1',
                  'select $$x$$','select /* x */ 1','select 1 from pg_catalog.pg_class']:
            with self.subTest(sql=s),self.assertRaises(ValueError):
                validate(s,self.sql)
        validate(rewrite(self.sql),self.sql)
        validate(report('ALL','2026-11-30','postgres'),report('ALL','2026-11-30','postgres'))

    def test_index_boundary(self):
        for target in [['trades','currency); DROP TABLE trades'],['users','id'],['trades'],['trades','book_id','book_id']]:
            with self.assertRaises(ValueError):
                compile_change(dict(sql=None,indexes=[target],reason=''),self.sql)

    def test_plan_based_discovery(self):
        self.assertEqual(discover(self.sql,[]),[])
        self.assertEqual(discover(self.sql,['Seq Scan trade_legs l 100 1 2']),[['trade_legs','trade_id']])
        self.assertEqual(discover(self.sql,['SEARCH v2','SCAN v']),[['trade_valuations','trade_id','valuation_date']])

    def test_rollback_even_on_error(self):
        with cluster('sqlite') as db:
            db.execute('create table t(x)')
            with self.assertRaises(ValueError):
                with experiment(db,['create index ix on t(x)'],100) as query:
                    raise ValueError('abort')
            self.assertEqual(db.execute('pragma index_list(t)').fetchall(),[])

    def test_rounding_and_offsetting_changes(self):
        self.assertEqual([rounded(x) for x in (-5000,4999,5000)],[-1,0,1])
        cols=['book_code','desk_name','asset_class','counterparty_sector']+METRICS
        a=['a','b','c','d']+[1]*7
        b=['b','b','c','d']+[1]*7
        baseline,_=reconcile(cols,[a,b],[2]*7,True)
        for rows in [[a,a],[a],[b,a],[a[:-1]+[2],b[:-1]+[0]],[a[:-1]+[1.0],b]]:
            with self.assertRaises(ValueError):
                reconcile(cols,rows,[2]*7,True,baseline)

    def test_corrupt_then_recover(self):
        def advisor(args,ctx,usage):
            if not ctx['history']:
                return dict(sql=self.sql.replace('SUM(t.notional_amount)','SUM(t.notional_amount)+1'),
                            indexes=[],reason='<script>alert(1)</script>')
            self.assertIn('changed',ctx['history'][0]['result'])
            return offline(self.sql,ctx['plan'],2)
        self.assertEqual(self.run_case(advisor)['status'],'REVIEW')
        self.assertTrue((self.folder/'rollback.sql').exists())
        self.assertNotIn('<script>',(self.folder/'index.html').read_text())

    def test_regression_catches_seed_specific_error(self):
        # Perturb one row only when the original aggregate matches a second-seed value.
        with cluster('sqlite') as db,contextlib.redirect_stdout(io.StringIO()):
            seed(db,2000,43)
            n=db.execute(self.sql).fetchone()[6]
        def advisor(args,ctx,usage):
            item=offline(self.sql,ctx['plan'],2)
            item['sql']=self.sql.replace('SUM(t.notional_amount)',
                f'SUM(t.notional_amount)+CASE WHEN SUM(t.notional_amount)={n} THEN 1 ELSE 0 END')
            return item
        self.args.attempts=1
        result=self.run_case(advisor)
        self.assertEqual(result['status'],'HOLD')
        self.assertIn('changed',result['attempts'][0]['result'])
        self.assertFalse((self.folder/'candidate.sql').exists())

    def test_hold(self):
        self.args.currency='ALL'
        result=self.run_case()
        self.assertEqual(result['status'],'HOLD')
        self.assertTrue(any(result['baseline']['delta_counts_and_cents'].values()))
        self.assertFalse((self.folder/'change.md').exists())

    def test_retry_limit(self):
        self.args.attempts=2
        self.args.target_ms=0.000001
        result=self.run_case()
        self.assertEqual(result['status'],'HOLD')
        self.assertEqual(len(result['attempts']),2)

    def test_provider_shapes(self):
        proposal=dict(sql=None,indexes=[],reason='test')
        message={'content':json.dumps(proposal)}
        for name,body in [('anthropic',dict(content=[{'text':message['content']}],usage=dict(input_tokens=7))),
                          ('openai',dict(choices=[dict(message=message)],usage=dict(prompt_tokens=7))),
                          ('ollama',dict(message=message,prompt_eval_count=7))]:
            self.args.provider=name
            usage=dict(input=0,output=0)
            with patch.dict('os.environ',OPENAI_API_KEY='fixture',ANTHROPIC_API_KEY='fixture'),patch('urllib.request.build_opener') as client:
                client.return_value.open.return_value.__enter__.return_value.read.return_value=json.dumps(body).encode()
                self.assertEqual(propose(self.args,{},usage),proposal)
                self.assertEqual(usage['input'],7)

    def test_custom_report_and_grouped_rewrite(self):
        path=self.folder.parent/'report.sql'
        path.write_text(self.sql.replace('COUNT(DISTINCT t.trade_id)','COUNT(DISTINCT  t.trade_id)'))
        self.args.report=path
        def advisor(args,ctx,usage):
            return offline(ctx['original'],ctx['plan'],3)
        result=self.run_case(advisor)
        self.assertEqual(result['status'],'REVIEW')
        self.assertIn('LEFT JOIN',result['attempts'][0]['sql'])

    def test_custom_scope_mismatch_stops(self):
        path=self.folder.parent/'report.sql'
        path.write_text(self.sql.replace('SUM(t.notional_amount)','SUM(t.notional_amount)+1'))
        self.args.report=path
        with self.assertRaises(ValueError):
            self.run_case()
        self.assertEqual(json.loads((self.folder/'evidence.json').read_text())['status'],'ERROR')

    def test_window_and_anti_join_are_executable(self):
        queries = [
            'WITH m AS (SELECT trade_id, ROW_NUMBER() OVER (PARTITION BY trade_id '
            'ORDER BY valuation_date DESC) AS rn FROM trade_valuations) '
            'SELECT trade_id FROM m WHERE rn = 1 ORDER BY trade_id',
            'SELECT t.trade_id FROM trades t WHERE NOT EXISTS (SELECT 1 FROM '
            'trade_legs md WHERE md.trade_id = t.trade_id) ORDER BY t.trade_id',
        ]
        with cluster('sqlite') as db, contextlib.redirect_stdout(io.StringIO()):
            seed(db,20,42)
            with experiment(db,[],1000) as query:
                for sql in queries:
                    query(validate(sql,self.sql))
        with self.assertRaises(ValueError):
            validate('SELECT ROW_NUMBER() OVER (ORDER BY pg_sleep(1)) FROM trades',self.sql)

    def test_rejected_sql_only_in_local_diagnostics(self):
        invalid = 'SELECT forbidden FROM trades'
        def advisor(args,ctx,usage):
            if not ctx['history']:
                return dict(sql=invalid,indexes=[],reason='test')
            self.assertNotIn(invalid,json.dumps(ctx['history']))
            return offline(self.sql,ctx['plan'],2)
        state=self.run_case(advisor)
        self.assertEqual(state['attempts'][0]['rejected_sql_preview'],invalid)
        self.assertNotIn(invalid,(self.folder/'candidate.sql').read_text())
