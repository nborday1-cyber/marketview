const BASE = "https://api.geckoterminal.com/api/v2";
const NETWORKS = ["solana", "eth", "base", "bsc"];
const HEADERS = { Accept: "application/json;version=20230302", "User-Agent": "MarketView/13.0" };
const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const arr = value => Array.isArray(value) ? value : [];

async function getJson(path) {
  const response = await fetch(BASE + path, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  const body = await response.text();
  if (!response.ok) throw new Error("GeckoTerminal HTTP " + response.status + ": " + body.slice(0, 120));
  return JSON.parse(body);
}

function normalize(network, pool, included) {
  const a = pool?.attributes || {};
  const rel = pool?.relationships || {};
  const tokenId = rel.base_token?.data?.id || "";
  const token = included.get(tokenId) || {};
  const created = Date.parse(a.pool_created_at || "");
  const tx = a.transactions || {};
  const vol = a.volume_usd || {};
  const change = a.price_change_percentage || {};
  const reserve = num(a.reserve_in_usd);
  const price = num(a.base_token_price_usd);
  if (!price || !reserve || !tokenId) return null;
  return {
    chainId: network, tokenAddress: token.address || tokenId.split("_").slice(1).join("_"),
    name: token.name || String(a.name || "Unknown pool").split(" / ")[0],
    symbol: token.symbol || String(a.name || "—").split(" / ")[0],
    pairAddress: a.address || "", dexId: a.dex_id || "geckoterminal",
    url: a.address ? "https://www.geckoterminal.com/" + network + "/pools/" + encodeURIComponent(a.address) : null,
    pairCreatedAt: Number.isFinite(created) ? created : null,
    priceUsd: price, liquidityUsd: reserve,
    volume: { m5: num(vol.m5), h1: num(vol.h1), h6: num(vol.h6), h24: num(vol.h24) },
    txns: {
      m5: { buys: num(tx.m5?.buys), sells: num(tx.m5?.sells) },
      h1: { buys: num(tx.h1?.buys), sells: num(tx.h1?.sells) },
      h6: { buys: num(tx.h6?.buys), sells: num(tx.h6?.sells) },
      h24: { buys: num(tx.h24?.buys), sells: num(tx.h24?.sells) }
    },
    priceChange: { m5: num(change.m5), h1: num(change.h1), h6: num(change.h6), h24: num(change.h24) },
    marketCap: num(token.market_cap_usd), fdv: num(token.fdv_usd),
    boostsActive: 0, icon: token.image_url || null, description: "",
    links: [], sources: ["geckoterminal-new-pools"], tokenIsBase: true,
    discoveryType: "new-pool"
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const requested = Number(req.query?.limit);
  const limit = Number.isFinite(requested) ? Math.max(10, Math.min(100, Math.floor(requested))) : 60;
  const networks = typeof req.query?.networks === "string"
    ? req.query.networks.split(",").map(x => x.trim().toLowerCase()).filter(x => NETWORKS.includes(x)).slice(0, 4)
    : NETWORKS;
  if (!networks.length) return res.status(400).json({ error: "No supported networks requested." });

  const results = await Promise.allSettled(networks.map(async network => {
    const payload = await getJson("/networks/" + network + "/new_pools?page=1&include=base_token,quote_token");
    const included = new Map(arr(payload.included).map(x => [x.id, x.attributes || {}]));
    return { network, candidates: arr(payload.data).map(pool => normalize(network, pool, included)).filter(Boolean) };
  }));

  const feedStatus = {};
  const candidates = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const network = networks[i];
    if (result.status === "fulfilled") {
      feedStatus[network] = { ok: true, count: result.value.candidates.length };
      candidates.push(...result.value.candidates);
    } else {
      feedStatus[network] = { ok: false, error: String(result.reason?.message || result.reason).slice(0, 160) };
    }
  }
  candidates.sort((a, b) => (b.pairCreatedAt || 0) - (a.pairCreatedAt || 0));
  const fetchedAt = Date.now();
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");
  if (!candidates.length) {
    return res.status(502).json({
      error: "GeckoTerminal kunde inte returnera några nya pooler.",
      feedStatus, fetchedAt, candidates: []
    });
  }
  return res.status(200).json({
    fetchedAt, source: "GeckoTerminal public new-pools API",
    partial: results.some(x => x.status === "rejected"),
    feedStatus, candidates: candidates.slice(0, limit)
  });
}
