# MarketView 13 historical research harness

This branch adds a reproducible five-year, multi-asset four-hour benchmark (BTC, ETH, BNB, SOL, XRP, ADA, DOGE, LINK and LTC by default). It paginates Binance public klines for up to nine crypto pairs, runs sixteen independent rule-based strategy families per asset, including Donchian channel breakout, EMA trend, and 10-, 30- and 90-day time-series momentum variants, 30-day momentum with ADX thresholds of 22/25/30, plus an EMA/momentum confirmation ensemble, with trailing exits, uses next-candle-open entries, ATR stops/targets, conservative stop-first handling when both levels are touched in one OHLC candle, 1x exposure, 1% risk budget and explicit fee/slippage assumptions.

## Run
`npm test`
`MV_YEARS=5 MV_INTERVAL=4h MV_MIN_TRADES=5000 node scripts/historical-benchmark.mjs`

The benchmark writes `artifacts/historical-benchmark.json`. It exits with code 2 if the five strategy families across the nine default assets produce fewer than 5,000 actual trades. It never pads or fabricates trades.

## Interpretation
The full-period result is descriptive. Strategy selection must use the 60% training + 20% validation portion; the final 20% is an untouched confirmation sample. Training, validation, and test are each simulated independently from a fresh $10,000 account; do not combine their equity curves. Do not select strategies based on the untouched test. The default universe is nine crypto assets on 4h candles. Shorts are synthetic directional exposure; historical perpetual funding, borrow, liquidation and market impact are not modelled. This does not represent live fills, taxes, survivorship effects, or a diversified portfolio.

## Learning memory
The app's current journal is browser-local (localStorage), capped at 5,000 records. It can remember resolved paper outcomes in that browser, but it is not cross-device or server-shared memory. A secure shared database requires a configured authenticated database and ownership checks; do not expose service-role keys through public endpoints.


## Importing research trades into MarketView memory
After the GitHub Actions run completes, download the `marketview-five-year-benchmark` artifact from the workflow run. In MarketView, open Intelligence → Learning Memory and use **Importera historiska trades till AI-minnet** to import the JSON file. The browser stores up to 5,000 journal records and deduplicates by symbol, strategy, side and entry time. Imported rows are tagged `backtest_research` and `verified:false`; they are historical simulations, not broker fills. The existing learning recall can use these outcomes as research evidence, but they must not independently authorize trades.

The app's current memory is still browser-local. It persists across reloads in the same browser profile but is not synchronized across devices. Cross-device memory requires a properly authenticated durable database.


## Shared-account portfolio test
The benchmark also combines each strategy's trades across the nine assets into one simulated $10,000 account per strategy and per chronological split. The conservative model risks 0.25% per position with at most four concurrent positions; the diversified model risks 0.10% per position with at most nine concurrent positions. Both cap gross notional at or below 1x equity. Trade P&L is rescaled using each isolated asset trade's net R multiple, including its modeled fees and slippage. Portfolio drawdown is realized-only (closed trades); intratrade mark-to-market drawdown is not represented. This portfolio simulation is an additional approximation, not an exchange execution record.


## Strategy acceptance gate
A strategy is marked as a paper candidate only if its shared-account portfolio results meet all of these conditions: training PF at least 1.00, validation PF at least 1.10, at least 200 executed trades in the final test split, final-test PF at least 1.10, positive final-test net P&L, and realized closed-trade drawdown no greater than 20% in the conservative model; the diversified model must also have validation and final-test PF of at least 1.10 and positive final-test P&L. Passing this historical gate is not proof of future profitability and does not enable live execution. A higher-cost stress run is evaluated separately.


## Calendar-year consistency
The output also includes a calendar-year portfolio report for every strategy. Each year is evaluated as a separate $10,000 account with the diversified sizing model (0.10% risk per position, up to nine concurrent positions). This is a consistency diagnostic; it resets equity each year and does not represent one continuous compounded account.


## Less-common strategy research expansion

The benchmark now includes four additional hypotheses, all executed with the same next-candle-open entry, fees, slippage, stop-first intrabar handling, chronological splits and shared-account constraints:

- **Volatility squeeze breakout**: looks for unusually compressed ATR over the prior ten bars relative to the preceding 100 bars, then requires a 20-bar channel break and elevated volume. This tests volatility contraction followed by expansion rather than a plain channel breakout.
- **Liquidity sweep reversal**: looks for a wick through the prior 20-bar high/low followed by a close back inside the range, with a meaningful rejection wick and elevated volume. This is a candle-OHLC proxy for a liquidity sweep; it does not observe order-book stops or actual liquidations.
- **Failed 55-bar breakout reversal**: looks for a new channel extreme that closes back inside the old channel with a large rejection wick and elevated volume.
- **Range expansion follow-through**: requires true range to exceed 1.8 times the recent median and volume to exceed 1.5 times its baseline, with the close near the candle extreme and on the correct side of EMA200.

Two other existing less-common ideas are retained: RSI(2) mean reversion and Bollinger-band re-entry. These are hypotheses, not presumed edges. High win rate is reported alongside expectancy, profit factor, drawdown and net P&L.

The diversified shared-account model now explicitly enforces its 0.9x gross exposure cap (previously the report stated this cap but the simulator only enforced 1.0x). Tests cover this constraint and the two rejection-wick signal families.

Important limitations: OHLC candles cannot reveal actual order-book liquidity, stop clusters, liquidation prints or queue position. Funding, borrow, market impact and exchange-specific fill quality are still not included. Do not treat candle-based sweep labels as verified institutional order flow.


## Research expansion: factor and behavioral-anchor hypotheses

Two further candidates were added from newer cryptocurrency research:

- **CTREND-inspired factor proxy**: combines aligned 7-day, 30-day and 90-day returns with price relative to EMA200 and a volume confirmation. The published CTREND paper uses machine-learning methods over price and volume signals across a broad coin universe; MarketView's implementation is deliberately a transparent rules-based proxy, not a replication of the paper's model.
- **Behavioral anchored-low reversal proxy**: treats the prior 90-day low as a reference anchor and requires a sustained drawdown followed by a reclaim above the recent 10-bar high and a volatility-adjusted distance from the anchor. This tests the published lowest-price anchoring idea but does not claim to reproduce its exact portfolio construction.

The research assessment now labels any strategy that passes historical thresholds as `historical_candidate_only`, never as live-approved. The artifact includes a hard-coded `liveApproval.approved: false` until a separate forward-paper and execution-validation process exists.
