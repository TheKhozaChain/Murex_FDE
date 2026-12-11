-- Core Schema for Synthetic Financial Trade Reporting Platform
-- PostgreSQL 16+

DROP TABLE IF EXISTS trade_legs CASCADE;
DROP TABLE IF EXISTS trade_valuations CASCADE;
DROP TABLE IF EXISTS trades CASCADE;
DROP TABLE IF EXISTS trading_books CASCADE;
DROP TABLE IF EXISTS counterparties CASCADE;

CREATE TABLE counterparties (
    counterparty_id     SERIAL PRIMARY KEY,
    legal_name          VARCHAR(120) NOT NULL,
    credit_rating       VARCHAR(10)  NOT NULL,
    sector              VARCHAR(50)  NOT NULL,
    country_code        CHAR(2)      NOT NULL,
    is_active           BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE trading_books (
    book_id             SERIAL PRIMARY KEY,
    book_code           VARCHAR(30)  NOT NULL UNIQUE,
    desk_name           VARCHAR(60)  NOT NULL,
    asset_class         VARCHAR(30)  NOT NULL,
    base_currency       CHAR(3)      NOT NULL DEFAULT 'AUD'
);

CREATE TABLE trades (
    trade_id            BIGSERIAL PRIMARY KEY,
    trade_ref           VARCHAR(40)  NOT NULL UNIQUE,
    book_id             INT          NOT NULL REFERENCES trading_books(book_id),
    counterparty_id     INT          NOT NULL REFERENCES counterparties(counterparty_id),
    trade_date          DATE         NOT NULL,
    value_date          DATE         NOT NULL,
    maturity_date       DATE         NOT NULL,
    instrument_type     VARCHAR(30)  NOT NULL,
    direction           VARCHAR(10)  NOT NULL,
    notional_amount     NUMERIC(18,2) NOT NULL,
    currency            CHAR(3)      NOT NULL,
    trade_status        VARCHAR(20)  NOT NULL,
    created_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE trade_valuations (
    valuation_id        BIGSERIAL PRIMARY KEY,
    trade_id            BIGINT       NOT NULL REFERENCES trades(trade_id),
    valuation_date      DATE         NOT NULL,
    mtm_amount          NUMERIC(18,2) NOT NULL,
    realized_pnl        NUMERIC(18,2) NOT NULL,
    unrealized_pnl      NUMERIC(18,2) NOT NULL,
    dv01                NUMERIC(14,2) NOT NULL,
    fx_rate_to_aud      NUMERIC(12,6) NOT NULL,
    valuation_source    VARCHAR(30)  NOT NULL
);

CREATE TABLE trade_legs (
    leg_id              BIGSERIAL PRIMARY KEY,
    trade_id            BIGINT       NOT NULL REFERENCES trades(trade_id),
    leg_number          SMALLINT     NOT NULL,
    pay_receive         VARCHAR(10)  NOT NULL,
    fixed_float         VARCHAR(10)  NOT NULL,
    notional_amount     NUMERIC(18,2) NOT NULL,
    rate_or_spread      NUMERIC(10,6) NOT NULL
);

-- Legacy suboptimal index (low selectivity, rarely helps EOD reporting)
CREATE INDEX idx_trades_currency ON trades(currency);
