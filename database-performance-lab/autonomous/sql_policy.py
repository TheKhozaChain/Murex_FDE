"""Parse the restricted reporting language before permitting a lab trial."""
import sys
from pathlib import Path

from lab import TABLES, METRICS

sys.path.append(str(Path(__file__).resolve().parents[1]/'.sql-deps'))
try:
    from sqlglot import exp, parse
    from sqlglot.errors import SqlglotError
    from sqlglot.optimizer.scope import traverse_scope
except ImportError:
    raise SystemExit('Install SQLGlot first with npm run engineer:setup') from None

NODES = set('''select alias and or not is null boolean column count distinct eq neq gt gte lt lte
from group having identifier in join literal max min mul add order ordered round star subquery
sum table tablealias upper where cast datatype date timetostr anonymous coalesce cte with
case if exists window rownumber paren'''.split())


def inspect_query(sql, dialect):
    try:
        expressions = parse(sql, read=dialect)
        if len(expressions) != 1 or not isinstance(expressions[0], exp.Select):
            raise ValueError('Expected one report SELECT')
        tree = expressions[0]
        nodes = list(tree.walk())
        if len(nodes)>1200:
            raise ValueError('Report exceeds complexity limit')
        names = set()
        for node in nodes:
            if node.key not in NODES:
                raise ValueError('Outside report dialect: '+node.key)
            if isinstance(node, exp.Anonymous) and not (dialect=='sqlite' and node.name.lower()=='to_cents'):
                raise ValueError('Outside report dialect: function')
            if isinstance(node, exp.DataType) and node.this != exp.DataType.Type.DATE:
                raise ValueError('Only date casts are supported')
            if isinstance(node, exp.With) and node.args.get('recursive'):
                raise ValueError('Recursive query')
            if isinstance(node,(exp.Alias,exp.CTE,exp.Table,exp.Subquery)) and node.alias:
                names.add(node.alias.lower())
            if isinstance(node,exp.Table) and (node.db or node.catalog or not isinstance(node.this,exp.Identifier)):
                raise ValueError('Unsupported relation')
        for scope in traverse_scope(tree):
            for _, source in scope.selected_sources.values():
                if isinstance(source, exp.Table) and source.name.lower() not in TABLES:
                    raise ValueError('Unknown base table')
        return names
    except (SqlglotError, RecursionError, IndexError, KeyError) as error:
        raise ValueError('Outside report dialect: parse failure') from error
