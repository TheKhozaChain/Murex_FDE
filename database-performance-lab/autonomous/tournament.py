"""Model profiles, sequential request reservations and matched-trial standings."""
from decimal import Decimal, ROUND_CEILING
from statistics import median, pstdev

# Provider, model, USD per million input and output tokens.
PROFILES = {
    'mini': ('openai', 'gpt-5.4-mini', 0.75, 4.50),
    'sonnet': ('anthropic', 'claude-sonnet-5-5', 2., 10.),
    'opus': ('anthropic', 'claude-opus-5-5', 4., 20.),
    'astra': ('openai', 'gpt-6.3-astra', 8., 40.),
    'fable': ('anthropic', 'claude-fable-5-2', 8., 40.),
}


class BudgetStop(RuntimeError):
    pass


class Ledger:
    """One run, sequential requests. Retain uncertain reservations after transport failures."""
    def __init__(self, limit):
        self.limit = Decimal(str(limit))
        self.used = Decimal(0)
        self.entries = []
        self.closed = False

    @staticmethod
    def price(args, inputs, outputs):
        cost = inputs * Decimal(str(args.input_price)) + outputs * Decimal(str(args.output_price))
        return (cost / 1000000).quantize(Decimal('0.000000001'), rounding=ROUND_CEILING)

    def reserve(self, args, payload):
        # Text-only requests. Allow one token per serialized byte plus protocol overhead.
        cost = self.price(args, len(payload) + 2048, args.max_output)
        if self.closed or self.used + cost > self.limit:
            raise BudgetStop('Insufficient remaining budget for the next reservation')
        self.used += cost
        entry = dict(trial=args.trial, reserved_usd=float(cost), status='unconfirmed')
        self.entries.append(entry)
        return entry, cost

    def settle(self, ticket, args, inputs, outputs):
        entry, reserved = ticket
        if any(type(n) is not int or n < 0 for n in (inputs, outputs)) or inputs == 0:
            self.closed = True
            raise BudgetStop('Missing usage. Further requests disabled')
        actual = self.price(args, inputs, outputs)
        self.used += actual - reserved
        entry.update(status='metered', estimated_usd=float(actual), input_tokens=inputs,
                     output_tokens=outputs)
        if actual > reserved:
            self.closed = True
            raise BudgetStop('Reported usage exceeded reservation. Further requests disabled')

    def snapshot(self):
        return dict(limit_usd=float(self.limit), accounted_usd=float(self.used),
                    remaining_usd=float(max(0, self.limit-self.used)), requests=list(self.entries))


def standings(rows):
    board = []
    for name in dict.fromkeys(row['profile'] for row in rows):
        group = [r for r in rows if r['profile'] == name]
        done = [r for r in group if r['status'] in ('HOLD','REVIEW')]
        passed = [r for r in done if r['verdict'] == 'PASS']
        full = len(done) == len(group) and all(r.get('detail') != 'Inconsistent baseline' for r in done)
        costs = [r.get('usd') for r in done]
        total = round(sum(costs), 9) if full and None not in costs else None
        fast = [r['speedup'] for r in passed if r.get('speedup')]
        reviews = sum(r['expected']=='REVIEW' for r in group)
        # Never pool raw speeds across unlike workloads to estimate repeatability.
        spreads = []
        for case in {r['case'] for r in group}:
            ms = [r['candidate_ms'] for r in passed if r['case']==case and r.get('speedup')]
            if len(ms)>1 and median(ms)>0:
                spreads.append(100*pstdev(ms)/(sum(ms)/len(ms)))
        board.append(dict(profile=name, model=group[0]['model'], planned=len(group), completed=len(done),
                          passed=len(passed), eligible=full,
                          accuracy_pct=round(100*len(passed)/len(group), 3) if full else None,
                          median_seconds=round(median(r['elapsed_s'] for r in done), 4) if full else None,
                          median_speedup=round(median(fast), 3) if full and fast and len(fast)==reviews else None,
                          worst_case_cv_pct=round(max(spreads), 2) if full and spreads and len(fast)==reviews else None,
                          estimated_usd=total,
                          usd_per_pass=round(total/len(passed), 9) if total is not None and passed else None))
    for key, column in [('accuracy_pct','accuracy_rank'),('median_seconds','latency_rank'),
                        ('median_speedup','speed_rank'),('usd_per_pass','cost_rank')]:
        values = sorted([r[key] for r in board if r[key] is not None and
                         (column=='accuracy_rank' or r['passed']==r['planned'])],
                        reverse=column in ('accuracy_rank','speed_rank'))
        for row in board:
            row[column] = 1 + values.index(row[key]) if row[key] in values and (
                column=='accuracy_rank' or row['passed']==row['planned']) else None
    return sorted(board, key=lambda r:(r['accuracy_rank'] or 999, r['cost_rank'] or 999,
                                       r['latency_rank'] or 999))
