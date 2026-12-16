import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from recover import recover


class RecoveryTests(unittest.TestCase):
    def test_hold_blocks_spend_and_mismatches_stop_escalation(self):
        def run(args, folder, advisor=None):
            if advisor:
                self.assertEqual(args.profile,'opus')
                return {'outcome':'Financial reconciliation','attempts':[{}]}
            return {'outcome':'Passed' if args.variant=='l4-sparse' else 'Baseline mismatch'}
        with TemporaryDirectory() as tmp, patch('recover.classify', side_effect=lambda state,_:state['outcome']):
            rows = recover(Path(tmp)/'results',1,1,'sonnet',runner=run)
        self.assertEqual([len(r['attempts']) for r in rows],[0,1])

    def test_distinguish_fallback_from_self_correction(self):
        def run(args, folder, advisor=None):
            if not advisor:
                return {'outcome':'Passed'}
            history=advisor(args,{}, {})
            self.assertTrue(history[0]['sql'])
            self.assertEqual(len(history),2 if args.profile=='sonnet' else 1)
            return dict(outcome='SQL validation' if args.profile=='mini' else 'Passed',
                        attempts=[{'result':'Test response'}],usd=.02)
        with TemporaryDirectory() as tmp, patch('recover.classify', side_effect=lambda state,_:state['outcome']):
            rows=recover(Path(tmp)/'results',1,1,'sonnet',runner=run,advisor=lambda _,ctx,u:ctx['history'])
        self.assertEqual([r['outcome'] for r in rows],['Escalated pass','Self-corrected'])
        self.assertEqual([r['additional_usd'] for r in rows],[.04,.02])


if __name__=='__main__':
    # CI-only integration. Supply deterministic SQL in place of a provider response.
    from enterprise import reference
    def fixture(args, context, usage):
        assert context['history'][0]['sql']
        if args.profile=='mini':
            return dict(sql=None,indexes=[[],[]],reason='Exercise the index cap')
        return reference(context['original'])
    with TemporaryDirectory() as tmp:
        rows=recover(Path(tmp)/'rehearsal',1,1,'sonnet',advisor=fixture)
        assert [r['outcome'] for r in rows]==['Escalated pass','Self-corrected'],rows
