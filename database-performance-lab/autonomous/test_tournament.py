import contextlib
import io
import json
import os
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

from compare import compare, options, settings
from tournament import BudgetStop, Ledger, PROFILES, standings


class TournamentTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dest = Path(tmp.name)/'comparison'
        env = patch.dict(os.environ, OPENAI_API_KEY='fixture-a', ANTHROPIC_API_KEY='fixture-b')
        env.start()
        self.addCleanup(env.stop)

    def execute(self, arguments):
        with contextlib.redirect_stdout(io.StringIO()):
            return compare(options(['--live', '--speedup', '2']+arguments), self.dest)

    def test_six_way_repeats_and_model_options(self):
        requests = []
        def reply(request,timeout):
            body = json.loads(request.data)
            requests.append(body)
            text = json.dumps(dict(reason='Test',sql=None,indexes=[
                ['trade_valuations','trade_id','valuation_date'],['trade_legs','trade_id']]))
            usage = dict(input_tokens=1000,output_tokens=100)
            if request.full_url.endswith('/responses'):
                result = dict(usage=usage,output=[dict(type='reasoning'),dict(type='message',
                    content=[dict(type='output_text',text=text)])])
            elif request.full_url.endswith('/messages'):
                result = dict(usage=usage,content=[dict(type='text',text=text)])
            else:
                result = dict(usage=dict(prompt_tokens=1000,completion_tokens=100),
                              choices=[dict(message=dict(content=text))])
            return io.BytesIO(json.dumps(result).encode())

        with patch('urllib.request.build_opener') as client:
            client.return_value.open.side_effect = reply
            result = self.execute(['--models','all','--repeats','2','--effort','astra=high',
                                   '--effort','mini=low','--effort','opus=medium',
                                   '--tokens','astra=5000','--tokens','fable=3000'])
        self.assertEqual(len(requests),10)
        self.assertEqual(len(result['rows']),12)
        self.assertEqual(len({r['path'] for r in result['rows']}),12)
        self.assertTrue(all(r['verdict']=='PASS' for r in result['rows']))
        self.assertEqual(len(result['leaderboard']),6)
        self.assertTrue(all(r['worst_case_cv_pct'] is not None for r in result['leaderboard']))
        self.assertEqual(result['budget']['accounted_usd'],0.0684)
        self.assertEqual(requests[0]['reasoning_effort'],'low')
        self.assertEqual(requests[2]['output_config']['effort'],'medium')
        self.assertEqual(requests[3]['reasoning']['effort'],'high')
        self.assertEqual(requests[3]['max_output_tokens'],5000)
        self.assertEqual(requests[4]['max_tokens'],3000)
        self.assertEqual(requests[5]['model'],PROFILES['sonnet'][1])
        self.assertIn('accuracy_rank',(self.dest/'leaderboard.csv').read_text())
        self.assertNotIn('fixture-a',(self.dest/'comparison.json').read_text())

    def test_tiny_budget_blocks_network(self):
        with patch('urllib.request.build_opener') as client:
            result = self.execute(['--models','astra','--budget-usd','0.001'])
            client.return_value.open.assert_not_called()
        self.assertEqual(result['budget']['requests'],[])
        self.assertEqual(result['rows'][1]['status'],'Budget stop')
        self.assertIsNone(result['leaderboard'][1]['accuracy_rank'])

    def test_reservation_retained_on_missing_usage(self):
        ledger = Ledger(1)
        args = settings(options([]),'aud','mini')
        args.trial = 'trial'
        ticket = ledger.reserve(args,b'payload')
        with self.assertRaises(BudgetStop):
            ledger.settle(ticket,args,100,None)
        self.assertGreater(ledger.used,0)
        with self.assertRaises(BudgetStop):
            ledger.reserve(args,b'next')

    def test_failures_do_not_win_latency_or_cost(self):
        rows = [dict(profile=k,model=k,expected='REVIEW',status='REVIEW',case='aud',verdict='PASS',
                     elapsed_s=5,candidate_ms=5,speedup=100,usd=.05) for k in ('mini','opus')]
        rows[0].update(verdict='FAIL',elapsed_s=.1,usd=0)
        winner,other = standings(rows)
        self.assertEqual(winner['model'],'opus')
        self.assertEqual(winner['cost_rank'],1)
        self.assertIsNone(other['latency_rank'])
        self.assertIsNone(other['cost_rank'])

    def test_invalid_configuration(self):
        with contextlib.redirect_stderr(io.StringIO()):
            for flags in [['--effort','mini=max'],['--budget-usd','nan'],['--models','opus,opus'],
                          ['--tokens','mini=-10'],['--openai-model','custom'],['--repeats','0']]:
                with self.subTest(flags=flags), self.assertRaises(SystemExit):
                    options(flags)

    def test_shared_auth_failure_skips_second_model(self):
        with patch('urllib.request.build_opener') as client:
            client.return_value.open.side_effect = urllib.error.HTTPError('url',401,'private',{},None)
            result = self.execute(['--models','mini,astra'])
            self.assertEqual(client.return_value.open.call_count,1)
        self.assertEqual(result['rows'][2]['status'],'Skipped')
        self.assertIn('401',result['rows'][2]['detail'])

    def test_confirmed_token_cutoff_stops_and_meters_request(self):
        response = dict(stop_reason='max_tokens',content=[dict(type='text',text='{"sql":')],
                        usage=dict(input_tokens=1000,output_tokens=4000))
        with patch('urllib.request.build_opener') as client:
            client.return_value.open.return_value=io.BytesIO(json.dumps(response).encode())
            result=self.execute(['--models','fable'])
            self.assertEqual(client.return_value.open.call_count,1)
        row=result['rows'][1]
        self.assertEqual(row['status'],'HOLD')
        self.assertIn('Output token limit',row['detail'])
        self.assertEqual(row['usd'],0.168)
