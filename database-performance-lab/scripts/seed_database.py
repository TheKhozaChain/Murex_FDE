#!/usr/bin/env python3
"""
Deterministic synthetic financial trade data generator for PostgreSQL.
Uses PostgreSQL COPY for fast local loading on macOS.

Usage:
    python scripts/seed_database.py --scale small   # 20k trades
    python scripts/seed_database.py --scale medium  # ~250k trades
    python scripts/seed_database.py --scale large   # ~500k trades
"""

import argparse
import io
import random
import time
from datetime import date, timedelta


SCALES = {
    "smoke": 2_000,
    "small": 20_000,
    "medium": 250_000,
    "large": 500_000,
}

SECTORS = ["Banking", "Sovereign", "Insurance", "Asset Management", "Corporate", "Energy"]
RATINGS = ["AAA", "AA+", "AA", "A+", "A", "BBB+", "BBB"]
COUNTRIES = ["AU", "NZ", "US", "GB", "SG", "JP", "DE"]
CURRENCIES = ["AUD", "USD", "EUR", "GBP", "JPY", "NZD"]
FX_TO_AUD = {"AUD": 1.0, "USD": 1.52, "EUR": 1.65, "GBP": 1.93, "JPY": 0.0101, "NZD": 0.91}
INSTRUMENTS = ["IRS", "FX_SWAP", "CCS", "FX_FWD", "BOND", "FRA"]
MULTI_LEG = {"IRS", "FX_SWAP", "CCS"}
STATUSES = ["LIVE", "LIVE", "LIVE", "AMENDED", "MATURED", "CANCELLED"]


def copy_rows(cur, table, columns, rows_iter):
    buf = io.StringIO()
    for row in rows_iter:
        buf.write("\t".join(str(x) for x in row) + "\n")
    buf.seek(0)
    cur.copy_from(buf, table, columns=columns)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dbname", required=True)
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--user", default=None)
    parser.add_argument("--scale", choices=SCALES.keys(), default="medium")
    args = parser.parse_args()

    import psycopg2
    n_trades = SCALES[args.scale]

    t0 = time.time()
    conn_kwargs = {"dbname": args.dbname, "host": args.host, "port": args.port}
    if args.user:
        conn_kwargs["user"] = args.user

    conn = psycopg2.connect(**conn_kwargs)
    conn.autocommit = False
    cur = conn.cursor()

    print(f"Truncating existing tables...")
    cur.execute("TRUNCATE trade_legs, trade_valuations, trades, trading_books, counterparties RESTART IDENTITY CASCADE;")

    generate(cur, n_trades, copy_rows, conn.commit)
    print("Running ANALYZE...")
    cur.execute("ANALYZE;")
    conn.commit()
    cur.close()
    conn.close()
    print(f"Done in {time.time() - t0:.1f}s.")


def generate(cur, n_trades, copy_rows, commit, seed=42):
    rng = random.Random(seed)
    # 1. Counterparties (200)
    print("Seeding counterparties...")
    cp_rows = []
    for i in range(1, 201):
        cp_rows.append((
            f"Synthetic Counterparty {i:03d} Ltd",
            rng.choice(RATINGS),
            rng.choice(SECTORS),
            rng.choice(COUNTRIES),
            "true" if rng.random() > 0.08 else "false",
        ))
    copy_rows(cur, "counterparties", ("legal_name", "credit_rating", "sector", "country_code", "is_active"), cp_rows)

    # 2. Trading Books (12)
    print("Seeding trading_books...")
    books = [
        ("AUD_IRS_01", "Rates Sydney", "Rates", "AUD"),
        ("AUD_IRS_02", "Rates Sydney", "Rates", "AUD"),
        ("USD_IRS_01", "Rates Global", "Rates", "AUD"),
        ("FX_G10_01", "FX Spot & Fwd", "FX", "AUD"),
        ("FX_SWP_01", "FX Swaps", "FX", "AUD"),
        ("CCS_APAC_01", "Cross Currency", "Rates", "AUD"),
        ("FI_GOV_01", "Fixed Income", "Credit", "AUD"),
        ("FI_CORP_01", "Fixed Income", "Credit", "AUD"),
        ("MM_FRA_01", "Money Markets", "Rates", "AUD"),
        ("MM_LIQ_01", "Treasury", "Rates", "AUD"),
        ("XVA_HDG_01", "XVA Desk", "Rates", "AUD"),
        ("STRUCT_01", "Structured Rates", "Rates", "AUD"),
    ]
    copy_rows(cur, "trading_books", ("book_code", "desk_name", "asset_class", "base_currency"), books)

    # 3. Trades, Valuations, Legs in batches
    print(f"Seeding {n_trades:,} trades + valuations + legs...")
    start_date = date(2025, 1, 1)
    total_days = (date(2026, 11, 30) - start_date).days
    val_dates = [date(2026, 11, 27), date(2026, 11, 28), date(2026, 11, 30)]

    batch_size = 25_000
    for batch_start in range(1, n_trades + 1, batch_size):
        batch_end = min(batch_start + batch_size - 1, n_trades)
        trade_rows = []
        val_rows = []
        leg_rows = []

        for tid in range(batch_start, batch_end + 1):
            book_id = rng.randint(1, len(books))
            cp_id = rng.randint(1, 200)
            td = start_date + timedelta(days=rng.randint(0, total_days))
            vd = td + timedelta(days=2)
            md = vd + timedelta(days=rng.choice([90, 180, 365, 730, 1825, 3650]))
            inst = rng.choice(INSTRUMENTS)
            direction = rng.choice(["BUY", "SELL"])
            notional = round(rng.uniform(100_000, 25_000_000), 2)
            ccy = rng.choice(CURRENCIES)
            status = rng.choice(STATUSES)

            trade_rows.append((
                f"TRD-{tid:08d}", book_id, cp_id, td.isoformat(), vd.isoformat(),
                md.isoformat(), inst, direction, f"{notional:.2f}", ccy, status
            ))

            # 3 valuation snapshots per trade
            fx = FX_TO_AUD[ccy]
            for vdate in val_dates:
                if vdate >= td:
                    mtm = round(rng.uniform(-250_000, 250_000), 2)
                    rpnl = round(rng.uniform(-50_000, 50_000), 2)
                    upnl = round(rng.uniform(-100_000, 100_000), 2)
                    dv01 = round(rng.uniform(-5_000, 5_000), 2)
                    val_rows.append((
                        tid, vdate.isoformat(), f"{mtm:.2f}", f"{rpnl:.2f}",
                        f"{upnl:.2f}", f"{dv01:.2f}", f"{fx:.6f}", "SYNTHETIC_EOD"
                    ))

            # 2 legs for multi-leg instruments, 1 leg for single-leg
            n_legs = 2 if inst in MULTI_LEG else 1
            for leg_num in range(1, n_legs + 1):
                pay_rec = "PAY" if leg_num == 1 else "RECEIVE"
                fix_flt = "FIXED" if leg_num == 1 else "FLOAT"
                rate = round(rng.uniform(0.015, 0.065), 6)
                leg_rows.append((
                    tid, leg_num, pay_rec, fix_flt, f"{notional:.2f}", f"{rate:.6f}"
                ))

        copy_rows(
            cur, "trades",
            ("trade_ref", "book_id", "counterparty_id", "trade_date", "value_date",
             "maturity_date", "instrument_type", "direction", "notional_amount", "currency", "trade_status"),
            trade_rows,
        )
        copy_rows(
            cur, "trade_valuations",
            ("trade_id", "valuation_date", "mtm_amount", "realized_pnl",
             "unrealized_pnl", "dv01", "fx_rate_to_aud", "valuation_source"),
            val_rows,
        )
        copy_rows(
            cur, "trade_legs",
            ("trade_id", "leg_number", "pay_receive", "fixed_float", "notional_amount", "rate_or_spread"),
            leg_rows,
        )
        commit()


if __name__ == "__main__":
    main()
