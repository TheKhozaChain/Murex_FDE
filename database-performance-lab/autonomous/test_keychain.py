import contextlib
import io
import os
import unittest
from unittest.mock import patch

from mac_keys import KeychainError, SESSION, active_key
from preflight import check_access


class KeychainTests(unittest.TestCase):
    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        use = self.stack.enter_context
        use(patch.dict(os.environ, OPENAI_API_KEY='', ANTHROPIC_API_KEY=''))
        use(patch.dict(SESSION, {}, clear=True))
        self.out = use(contextlib.redirect_stdout(io.StringIO()))
        self.enabled = use(patch('preflight.enabled',return_value=True))
        self.store = use(patch('preflight.keychain'))
        self.prompt = use(patch('preflight.hidden',return_value='fixture-secret'))
        self.lookup = use(patch('preflight.lookup',return_value=('ok','accepted')))
        use(patch('sys.stdin.isatty',return_value=True))
        self.models = {'openai':['mini','astra']}

    def test_first_use_and_next_invocation(self):
        self.store.side_effect = [None,None,'fixture-secret','fixture-secret']
        self.assertTrue(check_access(self.models))
        SESSION.clear()
        self.assertTrue(check_access(self.models))
        self.assertEqual(self.prompt.call_count,1)
        self.assertEqual(self.lookup.call_count,4)
        self.assertEqual(active_key('openai'),'fixture-secret')
        self.assertFalse(os.environ['OPENAI_API_KEY'])
        self.assertNotIn('fixture-secret',self.out.getvalue())
        self.assertEqual([c.args[1] for c in self.store.call_args_list],['read','save','read','read'])

    def test_invalid_retry_and_validation_before_replacing(self):
        self.store.side_effect = ['expired',None,'fixture-secret']
        self.lookup.side_effect = [('invalid','401'),('ok','accepted'),('ok','accepted')]
        self.assertTrue(check_access(self.models))
        self.assertEqual(self.store.call_args_list[1].args,('openai','save','fixture-secret'))

    def test_failed_check_never_overwrites(self):
        self.lookup.return_value = ('error','quota')
        self.assertFalse(check_access(self.models,replace=True))
        self.store.assert_not_called()

    def test_denied_or_bad_readback_stops(self):
        self.store.side_effect = [KeychainError('denied'),None,None,'wrong']
        self.assertFalse(check_access(self.models))
        self.prompt.assert_not_called()
        self.assertFalse(check_access(self.models))
        self.assertFalse(active_key('openai'))

    def test_env_and_opt_out_never_use_keychain(self):
        os.environ['OPENAI_API_KEY']='fixture-env'
        self.assertTrue(check_access(self.models))
        self.assertEqual(active_key('openai'),'fixture-env')
        self.enabled.return_value = False
        self.assertTrue(check_access({'anthropic':['sonnet']}))
        self.assertEqual(active_key('anthropic'),'fixture-secret')
        self.store.assert_not_called()
