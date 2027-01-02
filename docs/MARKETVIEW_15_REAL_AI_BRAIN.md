# MarketView 15 — Real AI Brain

## Architecture
- Nine specialist agents make separate model calls; a tenth, Chief AI Analyst, synthesizes their reports.
- Roles: Technical, Fundamental, News, Sentiment, Risk, Market Regime, Strategy Selector, Trade Validator, Portfolio Analyst and Chief AI.
- Structured JSON outputs are normalized and bounded. Failed/malformed agents become UNAVAILABLE or LIMITED.
- Specialist calls are concurrency-limited to three. Provider requests have 90-second timeouts.
- Agents use only the supplied market snapshot. Missing news, fundamentals, sentiment or holdings are explicitly unavailable, not neutral confirmation.
- Deterministic server-side gates override the LLM: no directional verdict unless data quality, validation, untouched test, risk and validator gates pass and the Chief agrees with technical direction.
- The council is analysis-only. executionEligible is always false and no broker order is submitted.

## Providers
- Local Ollama is supported only when MarketView runs locally and can reach loopback.
- Gemini requires the existing paid-tier configuration.
- OpenAI requires a server-side API key and configured model.
- A Vercel deployment cannot reach Ollama on a user's Mac through 127.0.0.1. Cloud AI requires a secure remote model endpoint or managed model API.

## Not included yet
- External market/news/fundamental/portfolio tool integrations.
- Durable server-side memory, event queue, independent data provenance and full tracing.
- Model-provider failover and per-agent evaluation benchmark.
- Broker execution. No live trading permissions were added.
