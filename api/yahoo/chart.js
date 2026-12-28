export default async function handler(req, res) {
  const q = req.query || {};
  const symbol = String(q.symbol || "AAPL").slice(0,40);
  const range = String(q.range || "6mo").slice(0,20);
  const interval = String(q.interval || "1d").slice(0,10);
  const pre = String(q.includePrePost || "false").slice(0,5);
  const path = `/v8/finance/chart/${encodeURIComponent(symbol).replaceAll("%5E","^")}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=${encodeURIComponent(pre)}`;
  const errors = [];
  for (const host of ["query1.finance.yahoo.com","query2.finance.yahoo.com"]) {
    try {
      const r = await fetch(`https://${host}${path}`, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/132.0.0.0 Safari/537.36", "Accept":"application/json" },
        signal: AbortSignal.timeout(7000)
      });
      const body = await r.text();
      if (!r.ok) throw new Error(`Yahoo ${host} HTTP ${r.status}: ${body.slice(0,180)}`);
      const data = JSON.parse(body);
      if (data?.chart?.error || !data?.chart?.result?.length) throw new Error(JSON.stringify(data?.chart?.error || "No chart result"));
      res.setHeader("Cache-Control","s-maxage=60, stale-while-revalidate=120");
      res.status(200).json(data);
      return;
    } catch (e) { errors.push(String(e.message || e)); }
  }
  res.status(502).json({error: "Yahoo Finance kunde inte nås: " + errors.join(" | ")});
}