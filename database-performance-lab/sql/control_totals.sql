-- Independent Control Totals for Financial Reconciliation
-- Run before and after optimization to verify zero-cent variance.

WITH latest_val AS (
    SELECT DISTINCT ON (v.trade_id)
        v.trade_id,
        v.mtm_amount,
        v.realized_pnl,
        v.unrealized_pnl,
        v.dv01,
        v.fx_rate_to_aud
    FROM trade_valuations v
    WHERE v.valuation_date <= DATE '2026-11-30'
    ORDER BY v.trade_id, v.valuation_date DESC
),
leg_counts AS (
    SELECT trade_id, COUNT(*) AS leg_cnt
    FROM trade_legs
    GROUP BY trade_id
)
SELECT
    COUNT(*) AS total_trades,
    SUM(COALESCE(lc.leg_cnt, 0)) AS total_legs,
    ROUND(SUM(t.notional_amount), 2) AS grand_total_notional,
    ROUND(SUM(lv.mtm_amount * lv.fx_rate_to_aud), 2) AS grand_total_mtm_aud,
    ROUND(SUM(lv.realized_pnl * lv.fx_rate_to_aud), 2) AS grand_total_realized_pnl_aud,
    ROUND(SUM(lv.unrealized_pnl * lv.fx_rate_to_aud), 2) AS grand_total_unrealized_pnl_aud,
    ROUND(SUM(lv.dv01), 2) AS grand_total_dv01
FROM trades t
JOIN counterparties c ON c.counterparty_id = t.counterparty_id
JOIN latest_val lv ON lv.trade_id = t.trade_id
LEFT JOIN leg_counts lc ON lc.trade_id = t.trade_id
WHERE t.trade_date >= DATE '2026-01-01'
  AND t.trade_status IN ('LIVE', 'AMENDED')
  AND c.is_active = TRUE;
