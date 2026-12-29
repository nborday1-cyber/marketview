# MarketView quality gates and release criteria

This document distinguishes automated code checks from operational acceptance. A green CI run does not mean the trading system is safe or ready for unattended operation.

## Automated checks in this repository

- Node.js syntax check for the server market-data handler.
- API tests for HTTP method and parameter validation.
- Fail-closed behavior when provider credentials are absent.
- Normalization and validation of provider candles.
- AI-review input validation and bounded response handling.

## Operational release blockers (must remain NOT APPROVED until proven)

1. **Durable paper ledger:** the current browser paper account and learning journal use localStorage. A browser-local ledger is not suitable as the authoritative account for unattended trading.
2. **Independent worker:** the current monitor is scheduled from the visible browser page. No server-side worker is deployed; closing the page stops monitoring.
3. **Atomic/idempotent execution:** no durable unique event/position transaction boundary has been verified across worker restarts or concurrent workers.
4. **Continuous exits:** a 1-minute candle polling monitor can miss intraminute execution details and does not guarantee broker-like stop execution. Paper simulation must disclose candle-resolution assumptions.
5. **Market data entitlements:** Alpaca and Massive credentials and plan entitlements must be configured and verified in the target environment. Missing keys must never be treated as valid data.
6. **Market calendars:** equities and indices must be gated by the provider's market clock and exchange calendar; crypto must remain 24/7.
7. **Recovery and alerting:** restart recovery, stale-feed alerts, worker heartbeat, backup/restore, and a kill switch must be tested.
8. **Strategy evidence:** every strategy needs reproducible out-of-sample results with realistic spread, fees, slippage, sample size, and drawdown. A confidence score is not a win probability.

## Release policy

- Keep all broker/live-order credentials absent and live order paths disabled.
- Do not enable unattended auto-entry until all operational blockers have test evidence.
- A failed or stale feed must pause new entries; exits must raise an explicit monitoring fault rather than silently pretending to be protected.
- Promote to production only after a reviewed pull request, passing CI, preview smoke tests, and explicit release approval.
