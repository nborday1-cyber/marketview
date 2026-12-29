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


## Results: 30-family benchmark and pairs experiment (29 Dec 2026)

A completed five-year 4h run covered nine Binance spot symbols and 30 rule families, with 73,729 simulated trades. At base costs (0.10% fee and 0.02% slippage per side), several diversified shared-account variants cleared the historical PF gates. The strongest examples were 30-day time-series momentum with ADX 22 (training/validation/test PF 1.042/1.145/1.279; 631 test trades; +$669.65 test net; 2.91% realized drawdown) and ADX 25 (1.043/1.166/1.270; 624 trades; +$642.22; 2.98% DD). Volatility squeeze and range expansion also passed the base-cost historical gate.

Under higher costs (0.15% fee and 0.05% slippage per side), no one of those variants cleared all training, validation and test gates. ADX 22 had training/validation/test PF 0.964/1.069/1.173; ADX 25 had 0.966/1.088/1.164; ADX 30 had 0.973/1.109/1.112. Range expansion had stronger training/validation PF (1.193/1.313) but test PF 1.089, below the 1.10 threshold. These are historical candidates only, not live approvals. The final test period has been examined across many variants and is explicitly considered exploratory, not a pristine holdout.

A separate daily cointegration-pairs experiment examined 36 pairs across the same nine currently listed assets, with a rolling 180-day hedge ratio, simplified residual ADF filter, half-life filter and next-day-open execution. It generated 204 trades. Base-cost shared-account results: training 98 trades, PF 1.058, +$72.70; validation 54 trades, PF 0.634, -$342.54; test 51 trades, PF 0.490, -$250.30. At higher costs, training PF was 0.995, validation 0.601 and test 0.439, with test net -$290.06. The simple implementation is rejected. This is not a full Engle-Granger implementation: the zero-lag residual test is only a rough filter, the universe has survivorship bias, and funding/borrow/market impact are not modelled.

A newer 2026 published pairs study reports a more sophisticated cointegration/error-correction approach with out-of-sample median maximum drawdown of 15.29% and average annual Sharpe of 0.69 per pair; this is a research reference, not a promise that MarketView's simpler model should work. A separate 2025 copula-based study also documents how transaction costs can erase gross pair-trading returns in some variants.

The live approval flag remains hard-coded false. Before any live consideration, MarketView needs a truly future forward-paper period, reliable executable quotes and fills, funding/borrow costs, mark-to-market portfolio drawdown, delisted-asset controls, venue reconciliation and operational kill-switch tests.


## Walk-forward robustness findings

The 60/20/20 split alone made `range_expansion_20x` look strong: under higher costs its diversified portfolio had training/validation/test PF 1.253/1.276/1.201, +$292.35 test net and 4.39% realized drawdown. However, four fixed-parameter sequential walk-forward windows after the initial 60% warmup exposed a regime failure: the third fold lost $81.62 with PF 0.894 under higher costs. The stricter `range_expansion_20x_v18` also lost $122.62 in that fold (PF 0.779). Both are rejected as robust live candidates despite passing the aggregate 60/20/20 gate.

`ts_mom_30d_adx30` had positive diversified results in all four base-cost walk-forward folds (PF 1.041, 1.351, 1.176, 1.225), but the first higher-cost fold lost $37.25 (PF 0.973). Its higher-cost training PF was 0.973, below the 1.00 gate. It is not approved.

The walk-forward screen has been expanded to six fixed-parameter candidates: the two range-expansion variants, 30-day momentum ADX 30, volatility squeeze q30, and 30-day momentum ADX 22/25. A fold must have at least 25 diversified trades, PF >=1.05, positive net P&L and realized drawdown <=10% to qualify as a historical walk-forward candidate. This is still not a live approval or a future paper test.


## Funding carry experiment

The separate five-year 8h spot/perpetual funding carry benchmark successfully loaded nine Binance symbols from the public archive. It tested six entry/exit thresholds and holding windows with two-leg fees and slippage, a 1% ex-ante basis stop, and shared-account sizing. It was rejected.

At base costs (0.10% fee and 0.02% slippage per side; 0.48% total round-trip cost on the two-leg book), the lower-threshold variants generated trades but lost heavily in the final test: the 0.5bp/90-day variant had 236 test trades, PF 0.006 and -$661.60; the 0.8bp/90-day variant had 150 trades, PF 0.009 and -$415.80; the 1bp/60-day variant had 87 trades and -$228.12. At higher costs (0.15% fee and 0.05% slippage per side; 0.80% round-trip), the same variants lost -$936.13, -$597.55 and -$338.68 respectively. Higher thresholds produced too few test trades to assess. No funding carry variant qualified.

The initial funding API returned HTTP 451 from GitHub Actions, so the benchmark was moved to Binance Vision monthly ZIP archives for spot klines, perpetual klines and funding payments. CSV/ZIP parsing, timestamp normalization and funding alignment are unit-tested. The archive data run completed successfully; the negative funding strategy result is therefore not an empty-data artifact.

The base-cost walk-forward folds found `ts_mom_30d_adx22` and `ts_mom_30d_adx25` as historical walk-forward candidates under the diversified model, but the high-cost folds disqualified both: ADX22 had a negative first fold, while ADX25's first and third fold PFs fell below the 1.05 threshold. The intermediate ADX27 threshold is being tested as a final narrow robustness check. None of these candidates is live-approved.


## Cross-sectional momentum/reversal experiment

A five-year daily panel of nine current Binance spot symbols produced 1,826 aligned days. Six equal-weight long/short ranking variants were tested with top-three longs, bottom-three shorts, 0.9x gross exposure, 7/14-day holds, next-day open fills, and full six-leg round-trip fees/slippage. No variant qualified.

At base costs (0.24% round-trip on the gross book), 30-day reversal had test PF 1.681 and +$1,899.69, but training and validation PF were only 0.705 and 0.710. Seven-day reversal also had a positive final test but negative training/validation and 10.19% mark-to-market drawdown. Momentum variants lost money out of sample. Under higher costs (0.40% round-trip), 30-day reversal still had a positive test (+$1,059.16, PF 1.343) but training/validation PF were 0.630/0.596; 7-day reversal's test PF was 1.228 but it also failed earlier periods. These are regime-specific final-test reversals, not robust edges. The model also omits short borrow/funding costs and uses a current-universe panel with survivorship bias.

The intermediate ADX27 30-day momentum variant had high-cost diversified training/validation/test PF 0.963/1.080/1.135, +$339.06 test net and 3.31% realized drawdown. It fails the training and validation gates, and its first high-cost walk-forward fold is negative. ADX26/28 are being added to the final narrow walk-forward comparison; no live approval is granted.


## ADX26/28 interpolation result

The final narrow interpolation tested ADX26 and ADX28 in the same fixed-parameter four-fold walk-forward process. ADX26 passed all four base-cost folds (PF 1.057, 1.260, 1.118, 1.361), but under higher costs fold 1 lost $17.20 (PF 0.988) and fold 3 PF fell to 1.026. ADX28 also had a negative first high-cost fold (PF 0.965) and third-fold PF 1.016. Both variants additionally failed the aggregate high-cost training and validation gates (ADX26 PF 0.965/1.084; ADX28 0.967/1.075). The ADX threshold sweep is therefore not a live-approved edge.
