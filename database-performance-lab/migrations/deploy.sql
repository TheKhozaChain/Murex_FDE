-- Configure deployment lock timeout
SET lock_timeout = '1s';

-- Verify timeout
SHOW lock_timeout;

-- Create valuation lookup index
CREATE INDEX CONCURRENTLY idx_tv_trade_date
    ON public.trade_valuations
        (trade_id, valuation_date DESC);

-- Create trade leg lookup index
CREATE INDEX CONCURRENTLY idx_tl_trade_id
    ON public.trade_legs (trade_id);

-- Restore default timeout
RESET lock_timeout;
