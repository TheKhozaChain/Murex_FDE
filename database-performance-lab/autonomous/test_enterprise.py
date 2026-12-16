import unittest
from compare import options, workloads
from enterprise import LEVELS, breakdown, enforce, reference, source, perturb
from lab import cluster, report, seed, controls, reconcile
from proposals import compile_change


class EnterpriseTests(unittest.TestCase):
    def test_scope(self):
        self.assertEqual(workloads('suite'), ['aud','leg-notional','portfolio'])
        self.assertEqual(workloads('enterprise'),list(LEVELS))
        self.assertFalse(options(['--case','enterprise','--engine','postgres']).live)
        for case,(ccy,scope,day,_,cap) in LEVELS.items():
            sql=source(report(ccy,day,'postgres',scope),case)
            compile_change(reference(sql),sql)
            enforce({'indexes':[[]]*cap},cap)
            with self.assertRaises(ValueError):
                enforce({'indexes':[[]]*(cap+1)},cap)

    def test_sparse_fixture_exposes_inner_join(self):
        with cluster('sqlite') as db:
            seed(db,2000,812)
            perturb(db,'l4-sparse',True)
            original=source(report('AUD','2026-11-28','sqlite'),'l4-sparse')
            def read(sql):
                cur=db.execute(sql)
                return [x[0] for x in cur.description],cur.fetchall()
            totals=controls(db,True,'AUD','2026-11-28')
            base,delta=reconcile(*read(original),totals,True)
            self.assertFalse(any(delta.values()))
            sql=reference(original)['sql']
            reconcile(*read(sql),totals,True,base)
            with self.assertRaises(ValueError):
                reconcile(*read(sql.replace('LEFT JOIN','INNER JOIN')),totals,True,base)

    def test_cost_includes_failures_but_excludes_incomplete_batches(self):
        row=dict(case='l1-exposure',profile='mini',status='REVIEW',verdict='PASS',usd=.01)
        other=dict(row,status='HOLD',verdict='FAIL',usd=.02)
        self.assertEqual(breakdown([row,other])[0]['usd_per_pass'],.03)
        self.assertIsNone(breakdown([row,dict(other,status='Error')])[0]['usd_per_pass'])

    def test_reference_runner(self):
        from run import parse, investigate
        from pathlib import Path
        from tempfile import TemporaryDirectory
        args = parse(['--speedup','1','--attempts','1'])
        args.variant = 'l1-exposure'
        with TemporaryDirectory() as tmp:
            state = investigate(args, Path(tmp)/'trial')
        self.assertEqual(state['workload'],args.variant)
        self.assertGreater(state['attempts'][0]['comparisons'],0)
