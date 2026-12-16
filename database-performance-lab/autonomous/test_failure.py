import unittest
from compare import failure_category


class FailureTests(unittest.TestCase):
    def test_failed_stage(self):
        for stage in ('SQL generation','SQL validation','Database execution',
                      'Financial reconciliation','Rollback'):
            row = dict(status='HOLD', verdict='FAIL', stage=stage)
            self.assertEqual(failure_category(row), stage)
            self.assertEqual(failure_category(dict(row, detail='Performance target missed')),
                             'Performance target missed')

    def test_expected_hold_and_non_model_failures(self):
        row = dict(status='HOLD', verdict='PASS', detail='Existing control mismatch')
        self.assertIsNone(failure_category(row))
        self.assertEqual(failure_category(dict(row, verdict='FAIL')), 'Baseline controls')
        self.assertEqual(failure_category(dict(status='Budget stop')), 'Budget exhausted')
        self.assertEqual(failure_category(dict(status='Error')), 'API or infrastructure')
        self.assertIsNone(failure_category(dict(status='Bypassed')))
