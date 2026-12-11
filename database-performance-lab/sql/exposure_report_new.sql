-- Optimised EOD Book-Level Exposure & P&L Report
-- Target Valuation Date: 2026-11-30
-- Reporting Window: Trades booked on or after 2026-01-01

WITH leg_counts AS (
    SELECT
        trade_id,
        COUNT(*) AS leg_count
    FROM public.trade_legs
    GROUP BY trade_id
),
     latest_valuation_dates AS (
         SELECT
             trade_id,
             MAX(valuation_date) AS latest_date
         FROM public.trade_valuations
         WHERE valuation_date <= DATE '2026-11-30'
         GROUP BY trade_id
     )
SELECT
    b.book_code,
    b.desk_name,
    b.asset_class,
    c.sector AS counterparty_sector,
    COUNT(DISTINCT t.trade_id) AS trade_count,
    SUM(COALESCE(lc.leg_count, 0)) AS total_leg_count,
    ROUND(SUM(t.notional_amount), 2) AS total_notional,
    ROUND(SUM(v.mtm_amount * v.fx_rate_to_aud), 2) AS total_mtm_aud,
    ROUND(SUM(v.realized_pnl * v.fx_rate_to_aud), 2) AS total_realized_pnl_aud,
    ROUND(SUM(v.unrealized_pnl * v.fx_rate_to_aud), 2) AS total_unrealized_pnl_aud,
    ROUND(SUM(v.dv01), 2) AS total_dv01
FROM public.trades t
         JOIN public.trading_books b
              ON b.book_id = t.book_id
         JOIN public.counterparties c
              ON c.counterparty_id = t.counterparty_id
         JOIN latest_valuation_dates lv
              ON lv.trade_id = t.trade_id
         JOIN public.trade_valuations v
              ON v.trade_id = t.trade_id
                  AND v.valuation_date = lv.latest_date
         LEFT JOIN leg_counts lc
                   ON lc.trade_id = t.trade_id
WHERE
    t.trade_date >= DATE '2026-01-01'
  AND UPPER(t.trade_status) IN ('LIVE', 'AMENDED')
  AND c.is_active = TRUE
GROUP BY
    b.book_code,
    b.desk_name,
    b.asset_class,
    c.sector
ORDER BY
    b.book_code,
    c.sector;
