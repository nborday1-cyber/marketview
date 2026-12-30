# Connect MarketView to local Ollama

MarketView's AI route supports Ollama through its OpenAI-compatible API. This keeps inference on your Mac and does not require a cloud API key.

## Requirements
- macOS with Ollama installed and `qwen3:8b` downloaded
- Node.js 22 or newer

## Start MarketView locally

1. Open Terminal in the MarketView repository folder.
2. Install dependencies once: `npm install`.
3. Create your private local environment file: `cp .env.example .env.local`.
4. Start Ollama. If the Ollama menu-bar app is running, its local API is usually already available. Otherwise run `ollama serve` and leave that Terminal window open.
5. In a second Terminal window, start MarketView: `npm run dev`.
6. Open the local URL printed by Vercel CLI (normally `http://localhost:3000`) and open Trading AI.

## Verify the model

Run `curl http://127.0.0.1:11434/api/tags`. The response should include `qwen3:8b`. If it does not, run `ollama pull qwen3:8b`.

## Important
- Use the local MarketView URL. The public Vercel website cannot reach Ollama on your Mac at `127.0.0.1`.
- Do not set `OLLAMA_BASE_URL=http://127.0.0.1:11434` in Vercel; there, 127.0.0.1 means the Vercel server, not your Mac.
- Keep `.env.local` private; never commit it.
- This enables the AI chat and strategy-research endpoint only. It does not grant the bot trade-execution permissions.
