# MarketView Trading AI setup

The Trading AI chat and Strategy Research Lab use the shared `/api/marketview-ai` endpoint and the same MarketView knowledge context.

## No-API-cost development: local Ollama (recommended)

For a zero per-request cost setup, run the AI model locally on your own computer. The local model and prompts stay on that machine; the hosted Vercel deployment cannot access the Ollama process on your computer, so run MarketView locally while using this mode.

1. Install Ollama for macOS, Windows or Linux: https://ollama.com/download
2. Open a terminal and download a model:
   ```bash
   ollama pull qwen3:8b
   ```
   If the computer has limited memory, choose a smaller Qwen 3 model supported by your Ollama installation, such as `qwen3:4b`, and set that model name below.
3. Clone the repository and switch to the feature branch:
   ```bash
   git clone https://github.com/nborday1-cyber/marketview.git
   cd marketview
   git checkout feature/trading-copilot-chat
   ```
4. Install/sign in to the Vercel CLI and link the existing MarketView project once:
   ```bash
   npx vercel login
   npx vercel link --project marketview
   ```
5. Create a local-only `.env.local` file in the project root:
   ```dotenv
   OLLAMA_BASE_URL=http://127.0.0.1:11434
   MARKETVIEW_OLLAMA_MODEL=qwen3:8b
   ```
6. Keep the Ollama desktop app running (or start `ollama serve` in a separate terminal), then start MarketView:
   ```bash
   npx vercel dev
   ```
7. Open the local URL printed by Vercel CLI, usually http://localhost:3000. Use **Prata med Trading AI**.

The local AI route uses Ollama's OpenAI-compatible local chat endpoint. No Gemini, OpenAI or other hosted AI key is required. Do not upload `.env.local` to GitHub or Vercel.

## Cloud provider: Gemini (paid tier only for an EEA app)

Gemini API support is included for a later paid setup. Google’s current Gemini API Additional Terms say API clients made available to users in the EEA, Switzerland or UK may use only Paid Services. Therefore this project deliberately refuses to use Gemini's unpaid/free API quota for the hosted MarketView app in Sweden/EEA. Do not add a free-tier Gemini key to Vercel for this app.

If the user later chooses a paid Google project, set these server-side Vercel variables:

- `GEMINI_API_KEY`: Google AI Studio API key from https://aistudio.google.com/apikey
- `MARKETVIEW_GEMINI_PAID_TIER=true`: explicit confirmation that the key belongs to a paid Google project.
- Optional `MARKETVIEW_GEMINI_MODEL`: defaults to `gemini-3.8-flash`.

The paid Gemini key must remain server-side. Never place it in `index.html`, browser storage, or a `NEXT_PUBLIC_*` variable.

## Optional paid OpenAI fallback

- `OPENAI_API_KEY`: optional server-side fallback.
- `MARKETVIEW_CHAT_MODEL`: optional OpenAI model; defaults to `gpt-4.1-mini`.

## Shared MarketView knowledge context

For each chat request, the browser sends a compact context assembled from the running app:

- Full `MV_STRATEGIES` registry, including each strategy's entry, exit, risk and invalidation rules.
- Current chart instrument, timeframe, recent candles and candle freshness.
- Technical-analysis output and current market-regime assessment when available.
- Local paper-trading history: aggregate results by strategy, recent closed trades and open/pending paper positions.
- Saved Strategy Research Lab hypotheses and test notes.
- Available news headlines and current scanner candidates when present.

The local context is bounded to avoid sending the entire local trade database on every question. Paper-trading history and saved research are local to the browser and may not exist on another device or browser.

## Behaviour and safety

- The AI reasons using the MarketView specialist roles: technical, fundamental, news, sentiment, market regime, strategy selection, risk, trade validation, portfolio and Chief AI.
- Strategy definitions are not proof of profitability. Only supplied validation and out-of-sample results count as evidence.
- The assistant should answer directly, match the user's language, and use LONG / SHORT / WAIT for live directional questions when evidence supports a verdict.
- It must not invent prices, news, fundamentals, fills, balances, probabilities, win rates or backtest results.
- It must say when chart data is stale, incomplete or insufficient.
- Chat is advisory only. It cannot place, amend or close orders. Demo execution remains under MarketView's separate paper-trading engine.
- Strategy Research output is stored as `HYPOTHESIS_ONLY` and is never automatically activated.

## Validation checklist

1. Confirm Ollama is running and the selected model has been pulled.
2. Run MarketView locally with `npx vercel dev` and `OLLAMA_BASE_URL` set in `.env.local`.
3. Ask: "Vilka strategier finns i MarketView och när fungerar de bäst?"
4. Ask for a current chart analysis and verify that the answer uses the selected symbol, timeframe, chart candles, technical assessment and regime.
5. Ask it to summarize demo performance and check that it uses the local paper journal, not invented statistics.
6. Ask it to evaluate a strategy without evidence and verify that it calls it unvalidated.
7. Confirm no broker order is submitted by chat messages.
