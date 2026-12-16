import contextlib
import io
import os
import unittest
import urllib.error
from unittest.mock import patch

from compare import main
from preflight import lookup


class PreflightTests(unittest.TestCase):
    def setUp(self):
        session = patch.dict('mac_keys.SESSION', {}, clear=True)
        session.start()
        self.addCleanup(session.stop)
        persistence = patch('preflight.enabled', return_value=False)
        persistence.start()
        self.addCleanup(persistence.stop)
        env = patch.dict(os.environ, OPENAI_API_KEY='sk-proj-fixture', ANTHROPIC_API_KEY='sk-ant-fixture')
        env.start()
        self.addCleanup(env.stop)

    def test_check_only_all_models_without_generation(self):
        def fake(request, timeout):
            self.assertEqual(request.get_method(), 'GET')
            self.assertIsNone(request.data)
            if request.host == 'api.openai.com':
                self.assertEqual(request.get_header('Authorization'), 'Bearer sk-proj-fixture')
                self.assertIsNone(request.get_header('X-api-key'))
            else:
                self.assertEqual(request.host,'api.anthropic.com')
                self.assertEqual(request.get_header('X-api-key'), 'sk-ant-fixture')
                self.assertIsNone(request.get_header('Authorization'))
            return io.BytesIO(b'{"id":"model"}')
        with patch('urllib.request.build_opener') as client, patch('compare.compare') as run, \
                contextlib.redirect_stdout(io.StringIO()) as out:
            client.return_value.open.side_effect = fake
            self.assertEqual(main(['--check-only','--models','all']), 0)
            self.assertEqual(client.return_value.open.call_count,5)
            self.assertNotIn('fixture', out.getvalue())
            run.assert_not_called()

    def test_401_stops_before_lab_and_hides_response(self):
        with patch('urllib.request.build_opener') as client, patch('compare.compare') as run, \
                patch('sys.stdin.isatty',return_value=False), contextlib.redirect_stdout(io.StringIO()) as out:
            client.return_value.open.side_effect = urllib.error.HTTPError('url',401,'secret',{},io.BytesIO(b'secret'))
            self.assertEqual(main(['--live','--models','mini,astra','--engine','postgres']),2)
            self.assertEqual(client.return_value.open.call_count,1)
            self.assertIn('401',out.getvalue())
            self.assertNotIn('secret',out.getvalue())
            run.assert_not_called()

    def test_retry_key_before_live_run(self):
        with patch('preflight.lookup',side_effect=[('invalid','HTTP 401'),('ok','accepted')]) as probe, \
                patch('preflight.hidden',return_value='newkey'),patch('sys.stdin.isatty',return_value=True), \
                patch('compare.compare',return_value={'rows':[]}) as run,contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(main(['--live','--models','sonnet']),0)
            self.assertEqual(probe.call_args.args[-1],'newkey')
            run.assert_called_once()

    def test_distinguish_permissions_limits_and_connection(self):
        for code in (403,404,429,503):
            with patch('urllib.request.build_opener') as client:
                client.return_value.open.side_effect = urllib.error.HTTPError('url',code,'hidden',{},None)
                status, message=lookup('openai','mini','fixture')
                self.assertEqual(status,'error')
                self.assertIn(str(code),message)
        with patch('urllib.request.build_opener') as client:
            client.return_value.open.side_effect=TimeoutError('sensitive')
            self.assertIn('unknown',lookup('anthropic','sonnet','fixture')[1])

    def test_offline_and_swapped_keys_skip_network(self):
        with patch('urllib.request.build_opener') as client, patch('compare.compare',return_value={'rows':[]}):
            self.assertEqual(main([]),0)
            self.assertEqual(lookup('openai','mini','sk-ant-test')[0],'invalid')
            self.assertEqual(lookup('anthropic','sonnet','sk-proj-test')[0],'invalid')
            client.assert_not_called()
