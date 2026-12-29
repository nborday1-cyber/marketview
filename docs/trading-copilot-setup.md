# Trading Copilot setup

The Trading Copilot UI and serverless endpoint are included in MarketView.

## Required Vercel environment variable

Set this variable in the Vercel project that serves the MarketView domain:

- `OPENAI_API_KEY`: a server-side OpenAI API key with access to the Chat Completions API.

Optional:

- `MARKETVIEW_CHAT_MODEL`: model name; defaults to `gpt-4.1-mini`.

Add the variables for the required deployment environments and redeploy. Never put the API key in `index.html`, browser storage, or any `NEXT_PUBLIC_*` variable.

## Behaviour and safety

- The browser sends the recent conversation and the last 12 loaded chart candles to `/api/marketview-ai` with `action: chat`.
- The Strategy Research Lab sends user-provided transcripts to the same endpoint with `action: strategy-research`; output is saved as a hypothesis, never activated automatically.
- The endpoint keeps the provider key server-side and limits message count and input length.
- The Copilot is advisory only. It cannot place, amend, or close orders.
- If the key is missing, the endpoint returns HTTP 503 with a setup explanation.
- Market context reflects the currently loaded chart candle and is not guaranteed to be real-time.

## Validation checklist

1. Confirm `/api/marketview-ai` is deployed as a serverless function.
2. Confirm `OPENAI_API_KEY` is set in the production and preview environments as needed.
3. Open MarketView and use **Talk to Trading AI**.
4. Ask a general question and then ask it to analyse the current chart.
5. Confirm the assistant identifies missing/stale market data instead of inventing prices.
6. Confirm no broker order is submitted by chat messages.
