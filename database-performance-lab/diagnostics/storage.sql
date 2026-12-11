-- Measure additional index storage in MB
SELECT
    indexrelname,
    ROUND(
            pg_relation_size(indexrelid)
                / 1000000.0, 3
    ) AS size_mb,
    ROUND(
            SUM(pg_relation_size(indexrelid)) OVER ()
        / 1000000.0, 3
    ) AS total_mb
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
  AND indexrelname IN (
                       'idx_tv_trade_date',
                       'idx_tl_trade_id'
    );
