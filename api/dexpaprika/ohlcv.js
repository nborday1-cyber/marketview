const BASE = "https://api.dexpaprika.com";
const NETWORK_RE = /^[a-z0-9-]{2,32}$/;
const POOL_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const INTERVALS = new Set(["1m","5m","10m","15m","30m","1h","6h","12h","24h"]);
const WINDOWS = new Set(["-24h","-7d","-30d"]);

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const network = String(req.query?.network || "").toLowerCase();
  const pool = String(req.query?.pool || "");
  const interval = String(req.query?.interval || "1h");
  const start = String(req.query?.start || "-24h");
  const limitRaw = Number(req.query?.limit || 240);
  const limit = Number.isFinite(limitRaw) ? Math.max(10, Math.min(1000, Math.floor(limitRaw))) : 240;
  if (!NETWORK_RE.test(network) || !POOL_RE.test(pool) || !INTERVALS.has(interval) || !WINDOWS.has(start)) {
    return res.status(400).json({ error: "Ogiltig nätverks-, pool- eller chartparameter." });
  }
  const url = new URL(BASE + "/networks/" + encodeURIComponent(network) + "/pools/" + encodeURIComponent(pool) + "/ohlcv");
  url.search = new URLSearchParams({ start, interval, limit: String(limit) }).toString();
  try {
    const upstream = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "MarketView/12.0" },
      signal: AbortSignal.timeout(10000)
    });
    const body = await upstream.text();
    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: upstream.status === 403
          ? "Datakällan tillåter inte detta tidsintervall på nuvarande API-nivå."
          : "Chartdatakällan svarade med HTTP " + upstream.status,
        detail: body.slice(0, 180)
      });
    }
    const rows = JSON.parse(body);
    const candles = (Array.isArray(rows) ? rows : []).map(row => {
      const rawTime = row.time_open || row.timestamp || row.time;
      const parsed = typeof rawTime === "number" ? rawTime : Date.parse(rawTime);
      return {
        time: Math.floor(parsed > 1e12 ? parsed / 1000 : parsed),
        open: Number(row.open), high: Number(row.high),
        low: Number(row.low), close: Number(row.close),
        volume: Number(row.volume || 0)
      };
    }).filter(c => Number.isFinite(c.time) && c.time > 0 &&
      [c.open,c.high,c.low,c.close].every(Number.isFinite) &&
      c.high >= c.low && c.open > 0 && c.close > 0)
      .sort((a,b) => a.time-b.time)
      .filter((c,i,a) => i===0 || c.time>a[i-1].time);
    res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    return res.status(200).json({ network, pool, interval, start, fetchedAt: Date.now(), candles });
  } catch (error) {
    return res.status(502).json({ error: "Kunde inte hämta candlestick-data.", detail: String(error?.message || error).slice(0,180) });
  }
}
