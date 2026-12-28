const yahooCache = globalThis.__mvYahooCache || (globalThis.__mvYahooCache = new Map());
const yahooInflight = globalThis.__mvYahooInflight || (globalThis.__mvYahooInflight = new Map());
const yahooCooldown = globalThis.__mvYahooCooldown || (globalThis.__mvYahooCooldown = new Map());
function cacheTtl(range, interval) {
  const intraday = /^(1m|2m|5m|15m|30m|60m|90m|1h)$/.test(interval);
  return intraday ? 45_000 : (range === "1d" || range === "5d" ? 120_000 : 600_000);
}
function retryDelay(response) {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, 15 * 60_000) : 90_000;
}
export default async function handler(req, res) {
  const q = req.query || {};
  const symbol = String(q.symbol || "AAPL").slice(0,40);
  const range = String(q.range || "6mo").slice(0,20);
  const interval = String(q.interval || "1d").slice(0,10);
  const pre = String(q.includePrePost || "false").slice(0,5);
  const path = `/v8/finance/chart/${encodeURIComponent(symbol).replaceAll("%5E","^")}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=${encodeURIComponent(pre)}`;
  const key = [symbol,range,interval,pre].join("|"), now = Date.now(), ttl = cacheTtl(range, interval);
  const cached = yahooCache.get(key);
  if (cached && now - cached.savedAt < ttl) {
    res.setHeader("Cache-Control", `public, s-maxage=${Math.ceil(ttl/1000)}, stale-while-revalidate=300`);
    res.setHeader("X-MV-Data-Cache", "HIT");
    return res.status(200).json(cached.data);
  }
  if (yahooInflight.has(key)) {
    try {
      const data = await yahooInflight.get(key);
      res.setHeader("Cache-Control", `public, s-maxage=${Math.ceil(ttl/1000)}, stale-while-revalidate=300`);
      res.setHeader("X-MV-Data-Cache", "COALESCED");
      return res.status(200).json(data);
    } catch (e) {
      if (cached) {
        res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=600");
        res.setHeader("X-MV-Data-Cache", "STALE");
        return res.status(200).json(cached.data);
      }
    }
  }
  const task = (async () => {
    const errors = [];
    for (const host of ["query1.finance.yahoo.com","query2.finance.yahoo.com"]) {
      if ((yahooCooldown.get(host) || 0) > Date.now()) {
        errors.push(`Yahoo ${host} tillfälligt spärrad efter rate limit`);
        continue;
      }
      try {
        const r = await fetch(`https://${host}${path}`, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; MarketView/1.0)", "Accept":"application/json" },
          signal: AbortSignal.timeout(7000)
        });
        if (r.status === 429) {
          yahooCooldown.set(host, Date.now() + retryDelay(r));
          throw new Error(`Yahoo ${host} HTTP 429: rate limit; väntar innan nya anrop`);
        }
        const body = await r.text();
        if (!r.ok) throw new Error(`Yahoo ${host} HTTP ${r.status}: ${body.slice(0,140)}`);
        const data = JSON.parse(body);
        if (data?.chart?.error || !data?.chart?.result?.length) throw new Error(JSON.stringify(data?.chart?.error || "No chart result"));
        yahooCache.set(key, {data, savedAt:Date.now()});
        return data;
      } catch (e) { errors.push(String(e.message || e)); }
    }
    const stale = yahooCache.get(key);
    if (stale && Date.now() - stale.savedAt < 6 * 60 * 60_000) return stale.data;
    const err = new Error(errors.join(" | ") || "Yahoo Finance är tillfälligt otillgängligt.");
    err.status = errors.some(x => x.includes("429")) ? 429 : 502;
    throw err;
  })();
  yahooInflight.set(key, task);
  try {
    const data = await task;
    const isStale = (yahooCache.get(key)?.savedAt || 0) < Date.now() - ttl;
    res.setHeader("Cache-Control", isStale ? "public, s-maxage=15, stale-while-revalidate=600" : `public, s-maxage=${Math.ceil(ttl/1000)}, stale-while-revalidate=300`);
    res.setHeader("X-MV-Data-Cache", isStale ? "STALE" : "REFRESHED");
    return res.status(200).json(data);
  } catch (e) {
    res.setHeader("Retry-After", "90");
    return res.status(e.status || 502).json({error: e.status === 429
      ? "Yahoo Finance begränsar tillfälligt dataanrop (HTTP 429). MarketView har ingen färsk cache för just detta instrument ännu. Vänta 1–2 minuter och försök igen."
      : "Datakällan är tillfälligt otillgänglig: " + String(e.message || e)});
  } finally { yahooInflight.delete(key); }
}