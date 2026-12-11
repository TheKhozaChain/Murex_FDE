-- Configure deployment lock timeout
SET lock_timeout = '1s';

-- Verify timeout
SHOW lock_timeout;

-- Remove experimental indexes
DROP INDEX CONCURRENTLY IF EXISTS
    public.idx_tv_trade_date;

DROP INDEX CONCURRENTLY IF EXISTS
    public.idx_tl_trade_id;

-- Restore default timeout
RESET lock_timeout;
