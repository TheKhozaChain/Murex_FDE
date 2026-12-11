-- Verify index validity and readiness
SELECT
    c.relname AS index_name,
    i.indisvalid AS is_valid,
    i.indisready AS is_ready
FROM pg_index i
         JOIN pg_class c
              ON c.oid = i.indexrelid
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relname IN (
                    'idx_tv_trade_date',
                    'idx_tl_trade_id'
    );
