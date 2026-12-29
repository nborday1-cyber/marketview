import crypto from "node:crypto";

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function krakenSignature(path, postData, secret) {
  const nonce = new URLSearchParams(postData).get("nonce") || "";
  const hash = crypto.createHash("sha256").update(nonce + postData).digest();
  return crypto.createHmac("sha512", Buffer.from(secret, "base64")).update(Buffer.concat([Buffer.from(path), hash])).digest("base64");
}
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const expected = process.env.MARKETVIEW_LIVE_ACCESS_TOKEN;
  const supplied = req.headers["x-marketview-live-token"];
  if (!expected || !safeEqual(supplied, expected)) return res.status(401).json({ error: "Live access denied. Kontrollera din MarketView live-nyckel." });
  const apiKey = process.env.KRAKEN_API_KEY;
  const apiSecret = process.env.KRAKEN_API_SECRET;
  if (!apiKey || !apiSecret) return res.status(503).json({ error: "Kraken är inte konfigurerat på servern." });
  const body = req.body || {};
  const pair = String(body.pair || "").toUpperCase();
  const side = String(body.side || "").toLowerCase();
  const volume = Number(body.volume);
  const price = Number(body.price);
  const allowed = String(process.env.LIVE_KRAKEN_ALLOWED_PAIRS || "XBTUSD,XXBTZUSD,ETHUSD,ETHZUSD,SOLUSD").split(",").map(x => x.trim().toUpperCase()).filter(Boolean);
  const maxUsd = Math.max(1, Number(process.env.LIVE_MAX_ORDER_USD || 100));
  if (!/^[A-Z0-9]{3,20}$/.test(pair) || !allowed.includes(pair)) return res.status(400).json({ error: "Handelsparet är inte tillåtet i MarketViews live-konfiguration." });
  if (!["buy", "sell"].includes(side)) return res.status(400).json({ error: "Ogiltig orderriktning." });
  if (!Number.isFinite(volume) || volume <= 0 || !Number.isFinite(price) || price <= 0) return res.status(400).json({ error: "Ange giltig volym och limitpris." });
  if (volume * price > maxUsd) return res.status(400).json({ error: "Ordervärdet överskrider MarketViews maxgräns på " + maxUsd + " USD." });
  const nonce = String(Date.now()) + String(crypto.randomInt(1000, 9999));
  const params = new URLSearchParams({ nonce, pair, type: side, ordertype: "limit", price: String(price), volume: String(volume), oflags: "post" });
  const postData = params.toString();
  const path = "/0/private/AddOrder";
  try {
    const response = await fetch("https://api.kraken.com" + path, {
      method: "POST",
      headers: {
        "API-Key": apiKey,
        "API-Sign": krakenSignature(path, postData, apiSecret),
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "MarketView/LiveTrading"
      },
      body: postData,
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || (Array.isArray(data.error) && data.error.length)) {
      return res.status(502).json({ error: "Kraken avvisade ordern.", details: data.error || ["HTTP " + response.status] });
    }
    const result = data.result || {};
    return res.status(200).json({
      accepted: true,
      txid: result.txid || [],
      description: result.descr || {},
      status: "accepted_by_exchange",
      message: "Kraken har accepterat ordern. Kontrollera orderstatus innan den betraktas som fylld."
    });
  } catch (error) {
    return res.status(502).json({ error: "Kunde inte nå Kraken.", details: String(error?.message || error).slice(0, 160) });
  }
}
