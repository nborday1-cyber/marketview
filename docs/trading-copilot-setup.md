# MarketView Trading AI setup

The Trading AI chat and Strategy Research Lab use the shared MarketView AI endpoint: `/api/marketview-ai`.

## Free-first provider setup

The primary provider is Google Gemini. No OpenAI API key is required when Gemini is configured.

Required Vercel environment variable:

- `GEMINI_API_KEY`: create a key in Google AI Studio and add it as a server-side Vercel environment variable for Preview. Add Production only after the feature branch has been reviewed and merged.

Optional:

- `MARKETVIEW_GEMINI_MODEL`: defaults to `gemini-3.8-flash`.
- `OPENAI_API_KEY`: optional backward-compatible fallback only when Gemini is not configured.
- `MARKETVIEW_CHAT_MODEL`: optional OpenAI fallback model; defaults to `gpt-4.1-mini`.

Create a Gemini key at https://aistudio.google.com/apikey. In Vercel, open Project Settings -> Environment Variables, add `GEMINI_API_KEY`, select Preview for the feature branch, save, then redeploy. Do not paste the key into chat, source code, browser storage, or a `NEXT_PUBLIC_*` variable.

Google AI Studio's free tier is subject to model-specific quotas, eligibility and availability. Requests can be rate-limited or temporarily unavailable. Review Google's current pricing and data-use terms before sending sensitive information.

## Shared MarketView knowledge context

For each chat request, the browser sends a compact context assembled from the running app:

- Full `MV_STRATEGIES` registry, including each strategy's entry, exit, risk and invalidation rules.
- Current chart instrument, timeframe, recent candles and candle freshness.
- Existing technical-analysis output and current market-regime assessment when available.
- Current local paper-trading history: aggregate results by strategy, recent closed trades and open/pending paper positions.
- Saved Strategy Research Lab hypotheses and their test notes.
- Available news headlines and current scanner candidates when present.

This context is local to the browser. Paper-trading history and saved research may not exist on another device or browser. Context is bounded to avoid sending the entire local trade database on every question.

## Behaviour and safety

- The AI reasons using the MarketView specialist roles: technical, fundamental, news, sentiment, market regime, strategy selection, risk, trade validation, portfolio and Chief AI.
- It must distinguish strategy definitions from independently validated performance. A strategy in the registry is not automatically profitable or approved.
- It should answer directly, match the user's language, and use LONG / SHORT / WAIT for live directional questions when the evidence supports a verdict.
- It must not invent prices, news, fundamentals, fills, balances, probabilities, win rates or backtest results.
- It must say when chart data is stale, incomplete or insufficient.
- Chat is advisory only. It cannot place, amend or close orders. Demo execution remains under MarketView's separate paper-trading engine.
- Strategy Research output is stored as `HYPOTHESIS_ONLY` and is never automatically activated.

## Validation checklist

1. Confirm `GEMINI_API_KEY` exists in Vercel Preview for `feature/trading-copilot-chat`.
2. Redeploy the preview branch.
3. Open the preview and ask: "Vilka strategier finns i MarketView och när fungerar de bäst?"
4. Ask for a current chart analysis and verify that the answer uses the selected symbol, timeframe, chart candles, technical assessment and regime.
5. Ask it to summarize demo performance and check that it uses the local paper journal, not invented statistics.
6. Ask it for a strategy with no evidence and verify that it calls it unvalidated.
7. Confirm no broker order is submitted by chat messages.
