-- Legacy EOD Book-Level Exposure & P&L Report
-- Target Valuation Date: 2026-11-30
-- Reporting Window: Trades booked on or after 2026-01-01

SELECT
    b.book_code,
    b.desk_name,
    b.asset_class,
    c.sector AS counterparty_sector,
    COUNT(DISTINCT t.trade_id) AS trade_count,
    SUM(
            (SELECT COUNT(*) FROM trade_legs l WHERE l.trade_id = t.trade_id)
    ) AS total_leg_count,
    ROUND(SUM(t.notional_amount), 2) AS total_notional,
    ROUND(SUM(v.mtm_amount * v.fx_rate_to_aud), 2) AS total_mtm_aud,
    ROUND(SUM(v.realized_pnl * v.fx_rate_to_aud), 2) AS total_realized_pnl_aud,
    ROUND(SUM(v.unrealized_pnl * v.fx_rate_to_aud), 2) AS total_unrealized_pnl_aud,
    ROUND(SUM(v.dv01), 2) AS total_dv01
FROM trades t
         JOIN trading_books b
              ON b.book_id = t.book_id
         JOIN counterparties c
              ON c.counterparty_id = t.counterparty_id
         JOIN trade_valuations v
              ON v.trade_id = t.trade_id
WHERE
    TO_CHAR(t.trade_date, 'YYYY-MM-DD') >= '2026-01-01'
  AND UPPER(t.trade_status) IN ('LIVE', 'AMENDED')
  AND c.is_active = TRUE
  AND v.valuation_date = (
    SELECT MAX(v2.valuation_date)
    FROM trade_valuations v2
    WHERE v2.trade_id = t.trade_id
      AND v2.valuation_date <= DATE '2026-11-30'
)
GROUP BY
    b.book_code,
    b.desk_name,
    b.asset_class,
    c.sector
ORDER BY
    b.book_code,
    c.sector;
