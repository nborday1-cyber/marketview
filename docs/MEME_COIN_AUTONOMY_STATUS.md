# Meme Coin Autonomy – implementation status

Last updated: 2027-01-02
Branch: `marketview-13-ai-trading-intelligence`

This file is the handover checklist for the autonomous crypto research and demo-trading work. A feature is not complete because a UI label exists; it must have working data, explicit failure states, tests and a deployed smoke test.

## Completed in the current development pass

- [x] GeckoTerminal new-pool discovery for Solana, Ethereum (`eth`), Base and BNB Chain (`bsc`).
- [x] Independent per-chain failure handling; successful chain results survive another chain's RPC/API failure.
- [x] Regression test for partial multi-chain failure.
- [x] First-pass read-only Contract Guard integrated into the existing `/api/smart-money?mode=contract-guard` route to stay within Vercel Hobby's 12-function limit.
- [x] Solana SPL mint existence/program/initialization/supply/decimals/mint-authority/freeze-authority checks.
- [x] Solana top-20 token-account concentration sample with explicit partial-data warning.
- [x] EVM code-existence and standard `totalSupply()` / `decimals()` checks for Ethereum, Base and BNB Chain.
- [x] Contract Guard fails closed: invalid/non-token accounts can be BLOCKED; successful partial checks remain WARNING; no current path returns VERIFIED.
- [x] Manual Contract Guard button and evidence panel in Meme Coin Lab.
- [x] Server-side RPC environment variable names documented in `.env.example`.
- [x] Contract Guard scope and limitations documented in `docs/CONTRACT_GUARD.md`.
- [x] DexScreener pair-quote route consolidated into `/api/dexscreener/discovery?mode=pair`, reducing API function count to 12 for Vercel Hobby.
- [x] Full GitHub CI and MarketView quality gates passed on commit `62bd89753858277e4f797fb953c132cb7cd7e7a6`.
- [x] Vercel Preview deployment READY for commit `62bd89753858277e4f797fb953c132cb7cd7e7a6`.
- [x] Preview smoke checks on the latest deployment: app HTML HTTP 200; GeckoTerminal discovery HTTP 200; invalid Trend Hunter pool HTTP 400; valid 5m Trend Hunter request HTTP 200 (a fresh pool correctly returned INSUFFICIENT_DATA / NO_TRADE; an established SOL/USDC pool returned 100 candles and NO_TRADE with explicit RSI/volume reasons); Contract Guard returned HTTP 503 WARNING because `SOLANA_RPC_URL` is not configured.

## Implemented but still limited

- [ ] Launch discovery is not true real-time chain-event detection. GeckoTerminal is a REST new-pools feed; DexScreener profile/boost feeds are discovery signals, not proof of first liquidity or first swap.
- [ ] First-discovered timestamp, durable global deduplication, event IDs, detection latency and last-successful per-chain heartbeat are not yet persisted server-side.
- [ ] Current Contract Guard is not a full audit. LP lock/burn, sellability/honeypot, taxes, proxy/admin ownership, complete holder census, creator/deployer history, wallet clustering, bundled buys and sniper activity are not implemented.
- [x] Added a first OHLCV-based Trend Hunter API mode (`/api/geckoterminal/discovery?mode=trend`) using 5-minute candles, EMA 9/21, RSI 14, ATR 14, relative volume and 20-candle range breakout/breakdown checks; it returns `executionEligible:false` and refuses to infer a trend from insufficient candles.\n- [ ] Trend analysis still lacks unique-buyer/holder growth, durable time-series history, organic-vs-paid classification, independent strategy backtests and a dedicated frontend view.
- [ ] Smart Money free mode is a limited Birdeye top-traders sample for a handful of trending tokens. It is not a global wallet ranking or verified wallet PnL.
- [ ] AI specialist perspectives currently exist as reasoning lenses in the chat prompt; they are not independent specialist agents exchanging evidence or voting.
- [ ] No meme-coin candidate is approved for paper execution. Existing discovery metadata explicitly keeps `mvExecutionEligible=false`.
- [ ] Existing paper engine/risk controls are not yet integrated with validated meme-coin Launch and Trend strategies.
- [ ] Durable trade memory, separate Launch/Trend performance, wallet-level realized/unrealized PnL and walk-forward/out-of-sample evaluation are not complete.

## Required server configuration

Set these only in Vercel server-side environment variables (Preview and Production as appropriate), never in frontend code:

- `SOLANA_RPC_URL`
- `ETHEREUM_RPC_URL`
- `BASE_RPC_URL`
- `BSC_RPC_URL`

No RPC credentials were present in the Preview deployment at the last smoke test. Contract Guard therefore correctly returned WARNING / HTTP 503 and performed no checks.

## Next implementation order

1. Add Solana Helius/Yellowstone or equivalent event-stream ingestion on a persistent worker/runtime; Vercel request functions are not a durable WebSocket consumer.
2. Persist launch events, first-seen timestamps, idempotency keys, per-chain heartbeat and measured ingest latency.
3. Extend Contract Guard with verified sell simulation, pool/LP provenance, creator/deployer and wallet-cluster risk; keep WARNING until evidence coverage is sufficient.
4. Build a time-series Trend Hunter using unique buyers, holder deltas, volume/liquidity acceleration and price-structure confirmation.
5. Upgrade wallet intelligence with transaction history, fees, realized/unrealized PnL and statistically meaningful sample confidence; disclose any paid Birdeye/Helius plan requirement.
6. Build explicit evidence objects and agent disagreement/validation outputs for AI decisions.
7. Integrate Launch and Trend signals with paper execution only after separate hard gates and risk sizing are tested.
8. Add durable trade journal/memory and walk-forward/out-of-sample tests, with fees, spread, slippage and liquidity-aware fills.
9. Add failure/restart/replay tests, mobile UI review and deployed endpoint smoke tests.

## Safety invariants

- No live-money orders, private-key custody or blockchain signing.
- A discovery score is not a win probability.
- A missing or stale security check is not a pass.
- No automatic meme-coin paper entry until Contract Guard is sufficiently complete and explicitly approved by the execution gate.
- No claim of profitability without independent out-of-sample evidence.
