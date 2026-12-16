"""Matched enterprise workloads. Reference SQL never enters a provider prompt."""
import re
from proposals import rewrite

# slug, currency, scope, as-of, seed, maximum new indexes
LEVELS = {
    'l1-exposure': ('AUD','all','2026-11-30',42,3),
    'l2-notional': ('AUD','rates','2026-11-28',7331,1),
    'l3-asof': ('AUD','all','2026-11-28',97,0),
    'l4-sparse': ('AUD','all','2026-11-28',811,0),
}
LEG = '(SELECT SUM(z.notional_amount) FROM trade_legs z WHERE z.trade_id = t.trade_id AND z.leg_number = 1)'


def source(sql, case):
    if case == 'l2-notional':
        return sql.replace('SUM(t.notional_amount)', f'SUM({LEG})')
    if case == 'l4-sparse':
        return sql.replace('SUM(t.notional_amount)', f'SUM(COALESCE({LEG}, t.notional_amount))')
    return sql


def perturb(db, case, fresh):
    if case not in ('l3-asof','l4-sparse'):
        return
    cur = db.cursor()
    # Force fallback to an earlier valuation. The held-out seed uses a different subset.
    divisor = 3 if fresh else 5
    cur.execute(f"DELETE FROM trade_valuations WHERE trade_id % {divisor}=0 AND valuation_date='2026-11-28'")
    if case == 'l4-sparse' or fresh:
        cur.execute(f'DELETE FROM trade_legs WHERE trade_id % {divisor}=0')
    db.commit()


def reference(sql):
    # A reproducible feasibility check using only the supplied report.
    sql = rewrite(sql)
    if LEG in sql:
        sql = sql.replace(LEG, 'z.first_amount').replace('\nWHERE',
            '\nLEFT JOIN (SELECT trade_id, SUM(notional_amount) AS first_amount FROM trade_legs '
            'WHERE leg_number = 1 GROUP BY trade_id) z ON z.trade_id = t.trade_id\nWHERE', 1)
    match = re.search(r'AND v.valuation_date = \(\s*SELECT MAX.*?AND v2.valuation_date <= ([^\n]+)\s*\)',sql,re.S)
    if not match:
        raise ValueError('Unexpected valuation source')
    join = ('JOIN (SELECT trade_id, MAX(valuation_date) AS md FROM trade_valuations '
            f'WHERE valuation_date <= {match[1]} GROUP BY trade_id) m '
            'ON m.trade_id = t.trade_id AND v.valuation_date = m.md')
    return dict(sql=sql.replace(match[0],'').replace('\nWHERE','\n'+join+'\nWHERE',1),
                indexes=[], reason='Group legs and eligible dates before joining trades.')


def enforce(proposal, limit):
    if isinstance(proposal, dict) and isinstance(proposal.get('indexes'), list) and len(proposal['indexes']) > limit:
        raise ValueError(f'Workload allows at most {limit} new indexes')


def breakdown(rows):
    """Summarize matched trials per workload. Unfinished trials cannot win on cost."""
    records = []
    for case, profile in dict.fromkeys((r['case'],r['profile']) for r in rows):
        group = [r for r in rows if r['case']==case and r['profile']==profile]
        done = [r for r in group if r['status'] in ('REVIEW','HOLD')]
        passed = sum(r['verdict']=='PASS' for r in done)
        complete = len(done)==len(group) and all(r.get('detail')!='Inconsistent baseline' for r in group)
        priced = complete and passed and all(r.get('usd') is not None for r in done)
        records.append(dict(case=case, profile=profile, cap=LEVELS[case][-1], planned=len(group),
                            completed=len(done), passed=passed, complete=complete,
                            usd_per_pass=round(sum(r['usd'] for r in done)/passed,6) if priced else None,
                            failures=sorted({r['failure_category'] for r in group if r.get('failure_category')})))
    return records
