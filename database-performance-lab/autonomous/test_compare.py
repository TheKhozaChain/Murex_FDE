import contextlib
import io
import json
import os
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

from compare import compare, options, score
from run import investigate


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)/'bench'
        env = patch.dict(os.environ, OPENAI_API_KEY='fixture-a', ANTHROPIC_API_KEY='fixture-b')
        env.start()
        self.addCleanup(env.stop)

    def execute(self, argv, runner=investigate):
        with contextlib.redirect_stdout(io.StringIO()):
            return compare(options(argv), self.folder, runner)['rows']

    def test_offline_no_network_and_challenge(self):
        with patch('urllib.request.build_opener') as client:
            rows = self.execute(['--case','leg-notional','--speedup','2'])
            client.assert_not_called()
        self.assertEqual([r['status'] for r in rows], ['REVIEW','Skipped','Skipped'])
        self.assertIn('z.leg_number', (self.folder/'leg-notional-offline-1/evidence.json').read_text())

    def test_no_keys_no_fake_scores(self):
        with patch.dict(os.environ, OPENAI_API_KEY='', ANTHROPIC_API_KEY=''):
            rows = self.execute(['--live','--speedup','2'])
        for r in rows[1:]:
            self.assertEqual(r['detail'],'Missing API key')
            self.assertNotIn('speedup', r)
            self.assertNotIn('usd', r)

    def test_fake_providers_real_measurements_and_retries(self):
        messages = []
        def reply(request,timeout):
            payload = json.loads(request.data)
            message = payload['messages'][0]['content']
            messages.append(message)
            # Return invalid SQL first, then an index proposal.
            valid = 'Outside report dialect' in message
            answer = json.dumps(dict(sql=None if valid else 'SELECT unknownfield FROM trades',
                              indexes=[['trade_legs','trade_id'],['trade_valuations','trade_id','valuation_date']],
                              reason='fixture'))
            if 'anthropic' in request.full_url:
                body = dict(content=[{'type':'thinking'},{'text':'```json\n'+answer+'\n```'}],
                            usage=dict(input_tokens=1000,output_tokens=100))
            else:
                body = dict(choices=[dict(message=dict(content=answer))],
                            usage=dict(prompt_tokens=1000,completion_tokens=100))
            return io.BytesIO(json.dumps(body).encode())

        with patch('urllib.request.build_opener') as client:
            client.return_value.open.side_effect = reply
            rows = self.execute(['--live','--speedup','2'])
        self.assertEqual([r['verdict'] for r in rows],['PASS']*3)
        self.assertEqual(len({r['fingerprint'] for r in rows}),1)
        self.assertEqual(len(messages),4)
        self.assertNotIn('Outside report dialect', messages[2])
        self.assertEqual([r['usd'] for r in rows],[0,0.0024,0.006])
        self.assertTrue((self.folder/'comparison.csv').exists())
        for path in self.folder.rglob('*'):
            if path.is_file():
                self.assertNotIn('fixture-a',path.read_text())
                self.assertNotIn('fixture-b',path.read_text())

    def test_failed_request_is_not_a_correct_hold(self):
        with patch('urllib.request.build_opener') as client:
            client.return_value.open.side_effect = urllib.error.HTTPError('url',401,'secret',{},None)
            rows = self.execute(['--live','--case','portfolio'])
        self.assertEqual([r['verdict'] for r in rows],['PASS','FAIL','FAIL'])
        self.assertEqual(rows[1]['detail'],'HTTP 401')
        self.assertNotIn('secret',(self.folder/'comparison.json').read_text())
        state = json.loads((self.folder/'portfolio-offline-1/evidence.json').read_text())
        state['attempts'] = [{'result':'Rejected'}]
        self.assertEqual(score(state,'HOLD')['verdict'],'FAIL')

    def test_mismatched_inputs_suppress_comparison(self):
        def runner(args,dest):
            if args.provider=='anthropic':
                args.seed += 2
            return investigate(args,dest,lambda a,c,u: __import__('proposals').offline(
                c['original'], c['plan'], 2))
        rows=self.execute(['--live','--speedup','2'],runner)
        self.assertTrue(all(r['detail']=='Inconsistent baseline' and r['speedup'] is None for r in rows))
