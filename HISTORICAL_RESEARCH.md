# MarketView 13 historical research harness

This branch adds a reproducible five-year BTCUSDT hourly benchmark. It paginates Binance public klines, runs five independent rule-based strategy variants, uses next-candle-open entries, ATR stops/targets, conservative stop-first handling when both levels are touched in one OHLC candle, 1x exposure, 1% risk budget and explicit fee/slippage assumptions.

## Run
`npm test`
`MV_YEARS=5 MV_MIN_TRADES=2000 node scripts/historical-benchmark.mjs`

The benchmark writes `artifacts/historical-benchmark.json`. It exits with code 2 if the five strategies produce fewer than 2,000 actual trades. It never pads or fabricates trades.

## Interpretation
The full-period result is descriptive. Strategy selection must use the 60% training + 20% validation portion; the final 20% is an untouched confirmation sample. Do not select strategies based on the untouched test. This is one instrument (BTCUSDT), one timeframe (1h), and a simulated long/short research model. It does not represent live fills, exchange funding, borrow costs, taxes, survivorship effects, or a diversified portfolio.

## Learning memory
The app's current journal is browser-local (localStorage), capped at 5,000 records. It can remember resolved paper outcomes in that browser, but it is not cross-device or server-shared memory. A secure shared database requires a configured authenticated database and ownership checks; do not expose service-role keys through public endpoints.
