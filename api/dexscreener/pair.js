const BASE = "https://api.dexscreener.com";
const CHAIN_RE = /^[a-z0-9-]{2,32}$/;
const PAIR_RE = /^[a-zA-Z0-9_-]{8,128}$/;

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const chain = String(req.query?.chain || "").toLowerCase();
  const pair = String(req.query?.pair || "");
  if (!CHAIN_RE.test(chain) || !PAIR_RE.test(pair)) {
    return res.status(400).json({ error: "Ogiltig chain eller pair-adress." });
  }
  try {
    const response = await fetch(BASE + "/latest/dex/pairs/" + encodeURIComponent(chain) + "/" + encodeURIComponent(pair), {
      headers: { Accept: "application/json", "User-Agent": "MarketView/12.1" },
      signal: AbortSignal.timeout(8000)
    });
    const body = await response.text();
    if (!response.ok) {
      return res.status(response.status).json({ error: "DexScreener live-data svarade HTTP " + response.status, detail: body.slice(0, 160) });
    }
    const payload = JSON.parse(body);
    const pairData = payload?.pair || (Array.isArray(payload?.pairs) ? payload.pairs[0] : null);
    if (!pairData) return res.status(404).json({ error: "Handelsparet hittades inte hos DexScreener." });
    const price = Number(pairData.priceUsd);
    if (!Number.isFinite(price) || price <= 0) return res.status(502).json({ error: "Datakällan saknar ett giltigt aktuellt pris." });
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.status(200).json({
      fetchedAt: Date.now(),
      pair: {
        priceUsd: price,
        priceChange: pairData.priceChange || {},
        volume: pairData.volume || {},
        txns: pairData.txns || {},
        liquidityUsd: Number(pairData.liquidity?.usd || 0)
      }
    });
  } catch (error) {
    return res.status(502).json({ error: "Kunde inte hämta memecoinens livepris.", detail: String(error?.message || error).slice(0, 160) });
  }
}
