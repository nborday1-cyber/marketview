# MarketView AI Trading Commander

## Product rule
All trade suggestions and demo entries must pass through one shared decision pipeline. Daytrade, swing, long-term, potential longs and potential shorts are different horizons/directions, not separate brains.

## Shared decision contract
Every candidate should carry:
- symbol, asset class, direction (LONG/SHORT), horizon (daytrade/swing/longterm), strategy ID and version
- source provider, candle timestamp, data age, market session and data-quality state
- entry, invalidation/stop, target, expected reward/risk and estimated costs
- multi-timeframe evidence, market regime, liquidity, news/fundamental evidence where relevant
- historical out-of-sample validation, sample size, profit factor, expectancy, drawdown and walk-forward status
- decision: APPROVE, WATCH or REJECT, plus explicit reason codes

## Central commander responsibilities
1. Normalize and deduplicate scanner candidates across all horizons.
2. Enforce freshness and instrument-specific data requirements.
3. Compare long and short cases using the same evidence and regime context.
4. Ask the risk manager to size each candidate and enforce portfolio, correlation, daily-loss and exposure caps.
5. Publish the exact same approved candidate to the recommendation feed and paper-entry engine.
6. Manage every open paper position independently of whether new entries are paused: monitor stop, target, time stop, invalidation, stale data and emergency kill switch.
7. Record candidate, decision, rejection reason, fill assumptions, fees/slippage, exit and realized result for learning.

## Recommendation and execution separation
The AI may recommend WATCH / potential long / potential short / swing / long-term. A recommendation is not an order. Demo auto-entry requires a valid fresh setup, defined stop and target, risk approval, duplicate checks and an auditable fill. Real broker execution remains disabled until provider permissions, order-state reconciliation, kill switch and explicit user approval are implemented and tested.

## Learning loop
- Store all closed trades and rejected candidates as structured observations.
- Use chronological train/validation/test splits and walk-forward testing. Include fees, spread, slippage, funding and borrow constraints where applicable.
- Keep experiments isolated from approved strategies. Never promote a strategy based on in-sample results or a small number of trades.
- Compare strategy versions against a baseline and across assets/regimes. Track expectancy, profit factor, drawdown, tail loss and stability, not win rate alone.
- Keep immutable strategy versions and rollback when forward-paper performance degrades.

## TradingLabOfficial and educational video ingestion
MarketView cannot assume it can lawfully or reliably bulk-download every Instagram video. Instagram access, captions and transcripts may require account/API permissions, and a public link alone does not provide a transcript to this app. The Strategy Intelligence panel accepts a user-provided transcript/caption and optional source link. AI extracts concepts and falsifiable hypotheses only. Each hypothesis must be independently specified, backtested, walk-forward validated and forward-paper tested before it can affect recommendations or entries. No strategy is auto-enabled from a video.

## Current implementation boundary
The current browser paper account remains local to the browser and runs only while the MarketView tab is open. The new Strategy Intelligence panel stores extracted hypotheses locally. It does not yet constitute a durable multi-user research database or scheduled background worker. Those require server-side storage, authenticated user identity and scheduled infrastructure.
