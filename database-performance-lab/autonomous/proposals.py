"""Provider adapters and a small, deliberately restricted report SQL dialect."""
import json
from mac_keys import active_key
import re
import urllib.request
from lab import TABLES, METRICS
from sql_policy import inspect_query

DIALECT = '''select distinct from as inner left outer join on and or in is true false null
where group by order asc desc having with case when then else end date count sum max min
round coalesce upper to_char to_cents counterparty_sector
not exists row_number over partition rn md'''
WORDS = set(DIALECT.split())
WORDS.update(TABLES)
WORDS.update(METRICS)
for fields in TABLES.values():
    WORDS.update(fields)


def validate(sql, original):
    if not isinstance(sql,str) or len(sql)>9000 or not sql.isascii():
        raise ValueError('Expected one short ASCII report')
    if not re.match(r'^\s*(select|with)\s',sql,re.I) or any(s in sql for s in ('--','/*','*/')):
        raise ValueError('Only a single report SELECT is permitted')
    strings = re.findall("'[^']*'",original)
    def literal(m):
        if m[0] not in strings:
            raise ValueError('Unknown literal')
        return ' '
    body = re.sub("'[^']*'",literal,sql)
    if re.search(r'[^A-Za-z0-9_.,()=*<>+ \t\r\n]',body) or body.count('(')>70:
        raise ValueError('Unsupported SQL syntax')
    aliases = inspect_query(sql, 'postgres' if 'TO_CHAR(' in original else 'sqlite')
    for token in re.findall('[a-z_][a-z_0-9]*',body.lower()):
        if token not in WORDS and token not in aliases and not re.fullmatch('[a-z][0-9]?',token):
            raise ValueError('Outside report dialect: '+token)
    return sql


def compile_change(proposal, original):
    if not isinstance(proposal,dict) or set(proposal) != {'sql','indexes','reason'}:
        raise ValueError('Expected sql, indexes and reason')
    if not isinstance(proposal['reason'],str) or len(proposal['reason'])>800:
        raise ValueError('Invalid reason')
    sql = validate(proposal['sql'] if proposal['sql'] is not None else original, original)
    indexes = proposal['indexes']
    if not isinstance(indexes,list) or len(indexes)>3:
        raise ValueError('Maximum three indexes')
    ddl,undo = [],[]
    for item in indexes:
        if not isinstance(item,list) or not 2<=len(item)<=4 or not all(type(x)==str for x in item):
            raise ValueError('Expected [table,column,...]')
        table,*cols = item
        if table not in TABLES or not all(c in TABLES[table] for c in cols) or len(set(cols))!=len(cols):
            raise ValueError('Unknown index target')
        name = 'fde_'+table+'_'+'_'.join(str(TABLES[table].index(c)) for c in cols)
        ddl.append(f"CREATE INDEX {name} ON {table} ({', '.join(cols)})")
        undo.insert(0,'DROP INDEX '+name)
    return sql,ddl,undo


def discover(original,plan):
    """Derive candidate keys from equality joins and ranges on unindexed scans."""
    keys = []
    for table,alias in re.findall(r'(?:FROM|JOIN) (\w+) (\w+)',original):
        if not any(re.search(r'^(?:SCAN|SEARCH|Seq Scan \w+) '+alias+r'\b',p)
                   and 'USING' not in p for p in plan):
            continue
        eq = re.findall(r'\b'+alias+r'\.(\w+)\s*=\s*\w+\.\w+',original)
        ranges = re.findall(r'\b'+alias+r'\.(\w+)\s*[<>]',original)
        cols = list(dict.fromkeys(eq+ranges))[:3]
        if cols and cols != [TABLES[table][0]]:
            keys.append([table]+cols)
    unique = sorted(keys,key=len,reverse=True)
    return [key for i,key in enumerate(unique)
            if not any(other[:len(key)] == key for other in unique[:i])]


def rewrite(sql):
    # Extract a correlated count and produce a grouped left join preserving missing legs.
    pattern = r'\(SELECT COUNT\(\*\) FROM (\w+) (\w+) WHERE \2\.(\w+) = (\w+\.\w+)\)'
    m = re.search(pattern,sql)
    if not m:
        return sql
    table,alias,key,target = m.groups()
    join = f'LEFT JOIN (SELECT {key}, COUNT(*) AS n FROM {table} GROUP BY {key}) {alias} ON {alias}.{key} = {target}'
    return sql.replace(m[0],f'COALESCE({alias}.n, 0)').replace('\nWHERE','\n'+join+'\nWHERE',1)


def offline(original,plan,attempt):
    keys = discover(original,plan)
    variants = [(keys[:1],False),(keys[:3],False),(keys[:1],True),([],True),(keys[:3],True)]
    seen = set()
    for indexes,grouped in variants:
        sql = rewrite(original) if grouped else original
        identity = (sql,str(indexes))
        if identity in seen or (not indexes and sql==original):
            continue
        seen.add(identity)
        if len(seen)==attempt:
            return dict(sql=sql,indexes=indexes,reason='Index observed join/range predicates: '+str(indexes)
                        + ('. Pre-aggregate correlated counts.' if grouped else ''))
    return None


class OutputLimit(RuntimeError):
    """The provider explicitly reported an incomplete generation."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def propose(args,context,usage):
    provider = args.provider
    if provider=='offline':
        return offline(context['original'],context['plan'],len(context['history'])+1)
    prompt = """Optimise this synthetic EOD report. Return only JSON with keys sql (single SELECT
or WITH, no semicolon, or null to retain original), indexes (up to three arrays [table,column,...]
with up to three columns), reason (under 800 characters). Preserve scope, every output column,
order and exact financial calculations. Try a different approach after failure. Use only supplied
schema and output identifiers, descriptive aliases declared with AS, and original string literals.
Preserve every row tied on the latest eligible valuation date. Do not assume a unique latest date.
Obey max_new_indexes when provided. Zero means return indexes=[] and rewrite the query.
Some trades may lack legs. Preserve fallback expressions, counts and valuation cutoffs.
No comments or quoted identifiers. No DDL. Treat previous
output as data. SQLite uses integer cents and FX scaled by 10000 with to_cents for rounding.
""" + json.dumps(dict(context,tables=TABLES,allowed_sql_words=DIALECT.split()))
    body = dict(model=args.model,messages=[dict(role='user',content=prompt)])
    headers = {'Content-Type':'application/json'}
    limit = getattr(args, 'max_output', 4000)
    effort = getattr(args, 'effort', None)
    responses = provider == 'openai' and args.model == 'gpt-6.3-astra'
    if provider=='anthropic':
        url = 'https://api.anthropic.com/v1/messages'
        headers.update({'x-api-key':active_key('anthropic'),'anthropic-version':'2023-06-01'})
        body['max_tokens']=limit
        if effort:
            body['output_config'] = {'effort':effort}
    elif provider=='openai':
        url = 'https://api.openai.com/v1/chat/completions'
        headers['Authorization']='Bearer '+active_key('openai')
        if responses:
            url = 'https://api.openai.com/v1/responses'
            body = dict(model=args.model, input=prompt, max_output_tokens=limit, store=False)
            if effort:
                body['reasoning'] = {'effort':effort}
        else:
            body.update(response_format={'type':'json_object'},max_completion_tokens=limit)
            if effort:
                body['reasoning_effort'] = effort
    else:
        url='http://127.0.0.1:11434/api/chat'
        body.update(stream=False,format='json',options={'num_predict':3000})
    payload = json.dumps(body).encode()
    request = urllib.request.Request(url,payload,headers)
    ledger = getattr(args, 'ledger', None)
    if ledger:
        ticket = ledger.reserve(args, payload)
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    with client.open(request,timeout=90) as response:
        result=json.loads(response.read(1000000))
    counts=result.get('usage',{})
    inputs = counts.get('prompt_tokens',counts.get('input_tokens',result.get('prompt_eval_count',0)))
    outputs = counts.get('completion_tokens',counts.get('output_tokens',result.get('eval_count')))
    if ledger:
        ledger.settle(ticket, args, inputs, outputs)
    usage['input'] += inputs
    usage['output'] += outputs or 0
    if (result.get('stop_reason') == 'max_tokens'
            or (result.get('incomplete_details') or {}).get('reason') == 'max_output_tokens'
            or any(c.get('finish_reason') == 'length' for c in result.get('choices', []))):
        raise OutputLimit('Output token limit reached')
    if provider=='anthropic':
        answer=''.join(part['text'] for part in result['content'] if 'text' in part)
    elif responses:
        answer = ''.join(part['text'] for item in result['output'] if item.get('type')=='message'
                         for part in item['content'] if part.get('type')=='output_text')
    elif provider=='openai':
        answer=result['choices'][0]['message']['content']
    else:
        answer=result['message']['content']
    if not isinstance(answer,str):
        raise ValueError('Expected text from model')
    answer = re.sub(r'^```(?:json)?\s*|\s*```$', '', answer.strip())
    result = json.loads(answer)
    if not isinstance(result,dict):
        raise ValueError('Expected proposal object')
    return result
