"""Disposable engines. No external DSN or user-supplied seed scripts."""
import contextlib
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from decimal import Decimal

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from seed_database import generate

SCHEMA = (ROOT / 'sql/01_schema.sql').read_text()
TABLES = {name: re.findall(r'^    (\w+)', body, re.M)
          for name, body in re.findall(r'CREATE TABLE (\w+) \((.*?)\);', SCHEMA, re.S)}
MONEY = {'notional_amount', 'mtm_amount', 'realized_pnl', 'unrealized_pnl', 'dv01'}
FX = 'fx_rate_to_aud'
METRICS = ['trade_count','total_leg_count','total_notional','total_mtm_aud',
           'total_realized_pnl_aud','total_unrealized_pnl_aud','total_dv01']


def scaled(value, scale):
    number = Decimal(value) * scale
    if number != int(number):
        raise ValueError('Fixture precision exceeds fixed point scale')
    return int(number)


def rounded(n):
    return (1 if n >= 0 else -1) * ((abs(n) + 5000) // 10000)


SCOPES = {
    'all': ('', lambda inst: True),
    'swaps': (" AND t.instrument_type IN ('IRS','CCS','FX_SWAP')", lambda i: i in ('IRS','CCS','FX_SWAP')),
    'bonds': (" AND t.instrument_type = 'BOND'", lambda i: i=='BOND'),
    'fx': (" AND t.instrument_type IN ('FX_SWAP','FX_FWD')", lambda i: i in ('FX_SWAP','FX_FWD')),
    'rates': (" AND t.instrument_type IN ('IRS','FRA')", lambda i: i in ('IRS','FRA'))
}


def report(currency, date, engine, scope='all'):
    sql = (ROOT / 'sql/exposure_report.sql').read_text()
    sql = re.sub(r'--[^\n]*', '', sql).strip().rstrip(';')
    sql = sql.replace('2026-11-30', date)
    if currency != 'ALL':
        sql = sql.replace('AND c.is_active', f"AND t.currency = '{currency}' AND c.is_active")
    sql = sql.replace('AND c.is_active', SCOPES[scope][0]+' AND c.is_active')
    if engine == 'sqlite':
        sql = sql.replace("TO_CHAR(t.trade_date, 'YYYY-MM-DD')", 't.trade_date').replace("DATE '", "'")
        sql = re.sub(r'ROUND\((SUM\([^)]+\)), 2\)',
                     lambda m: 'to_cents('+m[1]+')' if FX in m[1] else m[1], sql)
    return sql


@contextlib.contextmanager
def cluster(engine):
    if engine == 'sqlite':
        with contextlib.closing(sqlite3.connect(':memory:')) as db:
            db.create_function('to_cents', 1, rounded)
            db.execute('PRAGMA automatic_index=OFF')
            db.execute('PRAGMA temp_store=MEMORY')
            db.execute('PRAGMA max_page_count=32768')
            db.execute('PRAGMA trusted_schema=OFF')
            yield db
        return
    if any(k in os.environ for k in ('PGHOSTADDR','PGSERVICE','PGSERVICEFILE')):
        raise RuntimeError('Unset PostgreSQL connection overrides for private cluster use')
    import psycopg2
    with tempfile.TemporaryDirectory(prefix='fde-', dir='/tmp') as tmp:
        data = tmp + '/db'
        env = {k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL')}
        def run(*args):
            subprocess.run(args, env=env, check=True, stdout=subprocess.DEVNULL)
        run('initdb','-D',data,'-A','trust','--no-locale','-E','UTF8','-U','lab')
        ctl = ['pg_ctl','-D',data,'-w']
        run(*ctl,'-l',tmp+'/log','-o',f"-h '' -k {tmp} -c unix_socket_permissions=0700", 'start')
        try:
            with contextlib.closing(psycopg2.connect(host=tmp,port=5432,user='lab',dbname='postgres',
                                                    options='-c search_path=public')) as db:
                db.autocommit = True
                cur = db.cursor()
                cur.execute("CREATE ROLE analyst; REVOKE CREATE ON SCHEMA public FROM PUBLIC;"
                            "REVOKE TEMP ON DATABASE postgres FROM PUBLIC; SET temp_file_limit='128MB';"
                            "SET work_mem='8MB'; SET lock_timeout='2s'; SET jit=off")
                yield db
        finally:
            run(*ctl,'-m','immediate','stop')


def seed(db, size, seed_number):
    lite = isinstance(db, sqlite3.Connection)
    cur = db.cursor()
    if lite:
        schema = re.sub(r'(BIG)?SERIAL PRIMARY KEY','INTEGER PRIMARY KEY',SCHEMA)
        cur.executescript(re.sub(r'NUMERIC\(\d+,\d+\)','INTEGER',schema.replace(' CASCADE','')))
    else:
        cur.execute(SCHEMA)
        cur.execute('GRANT SELECT ON ALL TABLES IN SCHEMA public TO analyst')

    def load(cur, table, columns, rows):
        if lite:
            def convert(k,v):
                if k in MONEY:
                    return scaled(v,100)
                if k == FX:
                    return scaled(v,10000)
                return int(v == 'true') if k == 'is_active' else v
            rows = [tuple(convert(k,v) for k,v in zip(columns,row)) for row in rows]
            cur.executemany(f"INSERT INTO {table} ({','.join(columns)}) VALUES ({','.join('?'*len(columns))})",rows)
        else:
            from psycopg2.extras import execute_values
            execute_values(cur,f"INSERT INTO {table} ({','.join(columns)}) VALUES %s",rows,page_size=2000)
    generate(cur,size,load,db.commit,seed_number)
    cur.execute('ANALYZE')
    db.commit()


@contextlib.contextmanager
def experiment(db, ddl, timeout):
    lite = isinstance(db,sqlite3.Connection)
    cur = db.cursor()
    cur.execute('BEGIN')
    try:
        if not lite:
            cur.execute(f"SET LOCAL statement_timeout = {timeout}")
        for statement in ddl:
            cur.execute(statement)
        if lite:
            db.execute('PRAGMA query_only=ON')
        else:
            cur.execute('SET LOCAL ROLE analyst')
        def query(sql):
            if lite:
                end = time.monotonic()+timeout/1000
                db.set_progress_handler(lambda: int(time.monotonic()>end), 5000)
            try:
                cur.execute(sql)
                rows = cur.fetchmany(501)
                if len(rows)>500:
                    raise ValueError('Too many report groups')
                return [d[0] for d in cur.description],rows
            finally:
                if lite:
                    db.set_progress_handler(None,0)
        yield query
    finally:
        if lite:
            db.execute('PRAGMA query_only=OFF')
        cur.execute('ROLLBACK')
        cur.close()


def measure(query, sql, lite, samples):
    timings = []
    if lite:
        plan = [r[-1] for r in query('EXPLAIN QUERY PLAN '+sql)[1]]
    else:
        plan = []
        def walk(node):
            plan.append(' '.join(str(node.get(k,'')) for k in
                        ('Node Type','Relation Name','Alias','Actual Loops','Actual Rows','Actual Total Time')))
            for child in node.get('Plans',[]):
                walk(child)
        walk(query('EXPLAIN (ANALYZE, FORMAT JSON) '+sql)[1][0][0][0]['Plan'])
    first = None
    for _ in range(samples):
        t = time.perf_counter()
        cols, rows = query(sql)
        timings.append(round((time.perf_counter()-t)*1000,4))
        if first is not None and first != (cols,rows):
            raise ValueError('Unstable results')
        first = cols,rows
    return plan,timings,cols,rows


def controls(db, lite, currency, date, scope='all'):
    """Separate calculation over raw positions, independent of candidate SQL."""
    cur = db.cursor()
    cur.execute('SELECT counterparty_id FROM counterparties WHERE is_active')
    active = {r[0] for r in cur}
    cur.execute('SELECT trade_id FROM trade_legs')
    from collections import Counter
    legs = Counter(r[0] for r in cur)
    cur.execute('SELECT trade_id,valuation_date,mtm_amount,realized_pnl,unrealized_pnl,dv01,fx_rate_to_aud FROM trade_valuations')
    latest = {}
    for tid,day,*values in cur:
        if str(day)<=date and (tid not in latest or day>latest[tid][0]):
            latest[tid] = day,values
    totals = [0]*7
    cur.execute('SELECT trade_id,counterparty_id,trade_date,trade_status,currency,notional_amount,instrument_type FROM trades')
    for tid,cp,day,status,ccy,amt,inst in cur:
        if (not SCOPES[scope][1](inst) or tid not in latest or cp not in active or str(day)<'2026-01-01'
                or status not in ('LIVE','AMENDED') or currency not in ('ALL',ccy)):
            continue
        mtm,r,u,dv,fx = latest[tid][1]
        if not lite:
            amt,mtm,r,u,dv = (scaled(x,100) for x in (amt,mtm,r,u,dv))
            fx = scaled(fx,10000)
        totals = [a+b for a,b in zip(totals,[1,legs[tid],amt,mtm*fx,r*fx,u*fx,dv])]
    totals[3:6] = map(rounded,totals[3:6])
    return totals


def reconcile(cols, rows, totals, lite, baseline=None):
    if cols != ['book_code','desk_name','asset_class','counterparty_sector']+METRICS or not rows:
        raise ValueError('Report columns or population invalid')
    groups = {}
    for row in rows:
        key = tuple(row[:4])
        if key in groups or None in row:
            raise ValueError('Duplicate key or NULL')
        if any(type(v) not in (int,Decimal) for v in row[4:]):
            raise ValueError('Inexact financial type')
        groups[key] = [scaled(v,1 if lite or i<2 else 100) for i,v in enumerate(row[4:])]
    if baseline is not None and (groups != baseline or list(groups) != list(baseline)):
        raise ValueError('Group keys or exact amounts changed')
    delta = {k:sum(g[i] for g in groups.values())-totals[i] for i,k in enumerate(METRICS)}
    return groups,delta
