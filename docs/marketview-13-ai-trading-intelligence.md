# MarketView 13.0 — AI Trading Intelligence

## Unified decision council

The Intelligence workspace now renders one consolidated Chief AI decision above the ten specialist-agent assessments. The card reports LONG, SHORT or WAIT for the currently selected instrument and chart timeframe, the strategy (when approved), market regime, technical summary, validation/test evidence, and explicit blockers.

The council consumes the existing local analysis engine and specialist snapshot. It does not claim that the ten roles are separate model calls or independent sources of evidence.

## Promotion gates

A strategy must meet all of these conditions before the validator can pass:

- At least 12 validation trades.
- Positive validation expectancy.
- Validation profit factor at least 1.10.
- Validation maximum drawdown no greater than 20%.
- At least 20 trades in the separate chronological test segment.
- Positive test expectancy.
- Test profit factor at least 1.15.
- Test maximum drawdown no greater than 25%.
- Technical data must be available.

The strategy ranking uses the validation segment; the final test segment is reserved for confirmation. The Chief AI returns WAIT if any core analysis gate fails, if the risk agent cannot confirm its basic volatility assessment, or if the technical trend is not directional.

## Important limits

- LONG/SHORT is an analysis verdict, not an instruction to place an order.
- The result is limited to the currently selected instrument and chart timeframe; it is not automatically a long-term investment recommendation.
- Missing fundamental, sentiment, news or portfolio data is shown as missing/limited and is not treated as neutral confirmation.
- The existing local paper-trading engine remains separate. No broker execution or live-money permissions are added by this release.
- Local browser journal data is not synchronized across devices.
- Backtests remain historical simulations subject to data quality, sample size, fees, spread, slippage, liquidity and regime limitations. Passing the gate is not proof of future profitability.

## Manual verification

1. Open Intelligence and run the existing analysis.
2. Confirm the unified decision card appears above the ten agent cards.
3. With insufficient history or no strategy passing the gates, confirm the verdict is WAIT and the blocking reasons are visible.
4. With a passing strategy and a directional technical trend, confirm the card displays the corresponding conditional direction and its validation/test metrics.
5. Confirm no broker order is submitted by this analysis.
