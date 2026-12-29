# Crypto strategy research: high-frequency paper-trading candidate

Status: research hypothesis only. No strategy is approved for live execution.

## Scope for this phase
Only liquid crypto markets. The immediate objective is a reasonably frequent stream of high-quality demo trades, not maximum trade count or a headline win rate. Do not mix in equities, indices, forex or commodities in this phase.

## New research lead: hourly short-horizon reversal
Xue and Zhou, *Diagnostic expectations and cryptocurrency returns*, Journal of Economic Dynamics and Control (November 2026), study 319 Binance USDT pairs. They report negative one-hour return predictability for subsequent one-to-four-hour returns across most coins, including BTC and ETH. Their sample reports significantly negative coefficients for 204/319 coins at a one-hour horizon and 245/319 at a four-hour horizon. This is evidence of predictability, not proof that a particular executable strategy is profitable after realistic fees, spread, slippage and funding. Source: https://www.sciencedirect.com/science/article/abs/pii/S0165188926001612

A separate 2024 study, Deprez and Frömmel, tests 75,360 technical rules on Bitcoin and reports that selected rule portfolios can outperform buy-and-hold out of sample on a risk-return basis after transaction costs. It also emphasizes false-discovery control, realistic costs and out-of-sample testing. Source: https://www.sciencedirect.com/science/article/abs/pii/S1059056024003010

Caution: 2026 research on BTC timeframe sampling reports that very short timeframes can be overwhelmed by turnover and transaction costs; daily regime filters improve stability but do not by themselves establish profitability. Source: https://www.sciencedirect.com/science/article/pii/S3050700626000484

## Candidates to test, not to assume profitable
1. **1h return reversal**: fade unusually large prior-hour returns; compare fixed percentage thresholds with volatility-normalized returns. Execute only at the next bar open.
2. **1h reversal + 4h regime filter**: allow counter-move entries only when the 4h move is extended and price shows a confirmed rejection; separately test whether the regime filter improves expectancy.
3. **1h reversal + liquidity/volume filter**: require adequate quote volume and avoid abnormal spread/low-liquidity periods.
4. **Reversal with short time exits**: test 1h, 2h, 3h and 4h exits; include ATR stop and target, conservative stop-first handling if both are touched in one candle.
5. **Control strategies**: simple 1h momentum, EMA pullback and no-trade baseline, to check whether reversal is genuinely better.

## First benchmark universe and data
- Start with BTCUSDT and ETHUSDT, then test the existing liquid universe (BNB, SOL, XRP, ADA, DOGE, LINK, LTC) separately and as a shared account.
- Use 1h candles for entries and 4h candles only for lagged regime context. No same-bar execution or look-ahead.
- Expand to a survivorship-aware historical universe only after the first implementation is correct; current-symbol-only tests have survivorship limitations.
- Report trades per week, win rate, average win/loss, expectancy in R, profit factor, net P&L, maximum mark-to-market drawdown, exposure, holding time and cost share.

## Required validation
- Chronological train/validation/test splits and rolling walk-forward folds; no selecting thresholds on the final holdout.
- Base and stressed fees, spread and slippage; funding and borrow where relevant.
- Test both maker/taker execution assumptions, but do not assume maker fills without queue/fill modelling.
- Minimum 200 executed trades in the untouched evaluation set across the portfolio, plus meaningful per-asset sample sizes.
- Validation and test profit factor >= 1.10, positive net after costs, test drawdown <= 10%, and positive expectancy in most walk-forward folds. Also report confidence intervals and correct for multiple strategy/parameter searches.
- Reject any strategy whose profitability depends on one coin, one year, a single parameter value, or unrealistically low costs.

## Demo-only deployment gate
A historical pass only earns a forward-paper candidate label. Require at least 60 days and 100 closed forward-paper trades, PF >= 1.15 after observed costs, positive net, mark-to-market DD <= 10%, zero risk-control breaches, and reconciled candle/quote/fill/SL/TP records. Keep live approval hard-coded false until separate execution and safety review plus explicit user consent.

## Initial working hypothesis
The first strategy family to benchmark should be 1h volatility-normalized short-term reversal, optionally gated by a lagged 4h regime/extension filter. This is chosen because it is supported by recent hourly crypto return-predictability research and is plausibly frequent enough for demo evaluation. It is not yet a selected or approved trading strategy.
