export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  const apiKey = String(body.apiKey || "").trim();
  const product = String(body.product || "").toUpperCase();
  const resolution = String(body.resolution || "5min");
  const rangeDays = Math.min(1200, Math.max(2, Number(body.rangeDays) || 45));
  if (!apiKey) return res.status(400).json({ error: "Ange en Massive API-nyckel under Datakällor." });
  if (!["NQ", "GC", "ES", "CL"].includes(product)) return res.status(400).json({ error: "Endast NQ (Nasdaq-100), GC (guld), ES (S&P 500) och CL (WTI-olja) stöds här." });
  if (!["1min", "5min", "15min", "1hour", "1session"].includes(resolution)) return res.status(400).json({ error: "Ogiltig upplösning." });

  const base = "https://api.massive.com/futures/v1";
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - rangeDays * 86400000).toISOString().slice(0, 10);
  async function getJson(url) {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "MarketView/10.19" },
      signal: AbortSignal.timeout(12000)
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error("Massive svarade med ogiltigt JSON (" + response.status + ")."); }
    if (!response.ok) throw new Error(data.message || data.error || ("Massive HTTP " + response.status + ": " + text.slice(0, 220)));
    if (data.status && data.status !== "OK") throw new Error(data.message || "Massive kunde inte hämta data.");
    return data;
  }

  try {
    const contractUrl = new URL(base + "/contracts");
    contractUrl.searchParams.set("product_code", product);
    contractUrl.searchParams.set("date", today);
    contractUrl.searchParams.set("active", "true");
    contractUrl.searchParams.set("type", "single");
    contractUrl.searchParams.set("limit", "100");
    contractUrl.searchParams.set("sort", "days_to_maturity.asc");
    contractUrl.searchParams.set("apiKey", apiKey);
    const contractData = await getJson(contractUrl.toString());
    const contracts = (contractData.results || [])
      .filter(x => x && x.ticker && x.active !== false && x.type !== "combo")
      .sort((a, b) => Number(a.days_to_maturity ?? 99999) - Number(b.days_to_maturity ?? 99999));
    if (!contracts.length) throw new Error("Massive hittade inget aktivt " + product + "-kontrakt för " + today + ".");

    let chosen = null;
    let liquidityVerified = false;
    let sessionVolume = null;
    let rollMethod = "expiry_fallback";
    let snapshotWarning = "";

    // Snapshot volume ranks the active expiries. If the subscription does not include
    // snapshots, the fallback avoids contracts inside the final 7 calendar days.
    try {
      const snapshotUrl = new URL(base + "/snapshot");
      snapshotUrl.searchParams.set("product_code", product);
      snapshotUrl.searchParams.set("limit", "100");
      snapshotUrl.searchParams.set("apiKey", apiKey);
      const snapshotData = await getJson(snapshotUrl.toString());
      const byTicker = new Map((snapshotData.results || []).map(x => [x.ticker, x]));
      const ranked = contracts.map(contract => {
        const snap = byTicker.get(contract.ticker);
        const volume = Number(snap?.session?.volume ?? snap?.last_minute?.volume ?? 0);
        return { contract, volume, snap };
      }).filter(x => x.volume > 0).sort((a, b) => b.volume - a.volume);
      if (ranked.length) {
        chosen = ranked[0].contract;
        sessionVolume = ranked[0].volume;
        liquidityVerified = true;
        rollMethod = "session_volume";
      } else {
        snapshotWarning = "Snapshot saknade användbar sessionsvolym.";
      }
    } catch (snapshotError) {
      snapshotWarning = String(snapshotError.message || snapshotError).slice(0, 220);
    }

    if (!chosen) {
      // Prefer a contract with at least 7 days remaining; do not silently select an expiring contract.
      chosen = contracts.find(x => Number(x.days_to_maturity) >= 7) || contracts[0];
    }

    const barsUrl = new URL(base + "/aggs/" + encodeURIComponent(chosen.ticker));
    barsUrl.searchParams.set("resolution", resolution);
    barsUrl.searchParams.set("window_start.gte", from);
    barsUrl.searchParams.set("limit", ["1min", "5min", "15min", "1hour"].includes(resolution) ? "50000" : "2000");
    barsUrl.searchParams.set("sort", "window_start.desc");
    barsUrl.searchParams.set("apiKey", apiKey);
    const barsData = await getJson(barsUrl.toString());
    const bars = (barsData.results || []).map(row => {
      const rawTime = Number(row.window_start);
      const time = Math.floor(rawTime / 1e9);
      return {
        time,
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume || 0)
      };
    }).filter(x => Number.isFinite(x.time) && x.time > 0 &&
      Number.isFinite(x.open) && Number.isFinite(x.high) &&
      Number.isFinite(x.low) && Number.isFinite(x.close))
      .sort((a, b) => a.time - b.time);

    if (bars.length < 65) throw new Error("För få " + resolution + "-candles från Massive (" + bars.length + ").");
    const last = bars[bars.length - 1];
    const ageMinutes = Math.max(0, (Date.now() / 1000 - last.time) / 60);
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.status(200).json({
      product,
      contract: chosen.ticker,
      contractName: chosen.name || chosen.ticker,
      daysToMaturity: chosen.days_to_maturity ?? null,
      sessionVolume,
      liquidityVerified,
      rollMethod,
      snapshotWarning,
      resolution,
      rangeDays,
      ageMinutes,
      bars
    });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.status(502).json({ error: String(error.message || error).slice(0, 500) });
  }
}
