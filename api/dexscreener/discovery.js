const BASE = "https://api.dexscreener.com";
const DISCOVERY_FEEDS = [
  ["profiles", "/token-profiles/latest/v1"],
  ["recentUpdates", "/token-profiles/recent-updates/v1"],
  ["latestBoosts", "/token-boosts/latest/v1"],
  ["topBoosts", "/token-boosts/top/v1"]
];

async function getJson(path) {
  const response = await fetch(BASE + path, {
    headers: { Accept: "application/json", "User-Agent": "MarketView/11.9" },
    signal: AbortSignal.timeout(7000)
  });
  const body = await response.text();
  if (!response.ok) throw new Error("DexScreener HTTP " + response.status + " på " + path + ": " + body.slice(0, 140));
  return JSON.parse(body);
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.pairs)) return value.pairs;
  return [];
}

function chunks(values, size) {
  const out = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (String(req.query?.mode || "") === "pair") {
    const chain = String(req.query?.chain || "").toLowerCase();
    const pair = String(req.query?.pair || "");
    if (!/^[a-z0-9-]{2,32}$/.test(chain) || !/^[a-zA-Z0-9_-]{8,128}$/.test(pair)) {
      return res.status(400).json({ error: "Ogiltig chain eller pair-adress." });
    }
    try {
      const response = await fetch(BASE + "/latest/dex/pairs/" + encodeURIComponent(chain) + "/" + encodeURIComponent(pair), {
        headers: { Accept: "application/json", "User-Agent": "MarketView/13.0" },
        signal: AbortSignal.timeout(8000)
      });
      const body = await response.text();
      if (!response.ok) return res.status(response.status).json({ error: "DexScreener live-data svarade HTTP " + response.status, detail: body.slice(0, 160) });
      const payload = JSON.parse(body);
      const pairData = payload?.pair || (Array.isArray(payload?.pairs) ? payload.pairs[0] : null);
      if (!pairData) return res.status(404).json({ error: "Handelsparet hittades inte hos DexScreener." });
      const price = Number(pairData.priceUsd);
      if (!Number.isFinite(price) || price <= 0) return res.status(502).json({ error: "Datakällan saknar ett giltigt aktuellt pris." });
      res.setHeader("Cache-Control", "no-store, max-age=0");
      return res.status(200).json({ fetchedAt: Date.now(), pair: {
        priceUsd: price, priceChange: pairData.priceChange || {}, volume: pairData.volume || {},
        txns: pairData.txns || {}, liquidityUsd: Number(pairData.liquidity?.usd || 0)
      } });
    } catch (error) {
      return res.status(502).json({ error: "Kunde inte hämta memecoinens livepris.", detail: String(error?.message || error).slice(0, 160) });
    }
  }

  const requested = Number(req.query?.limit);
  const limit = Number.isFinite(requested) ? Math.max(30, Math.min(150, Math.floor(requested))) : 120;
  const feedResults = await Promise.allSettled(DISCOVERY_FEEDS.map(async ([name, path]) => ({
    name, rows: asArray(await getJson(path))
  })));

  const feedStatus = {};
  const records = new Map();
  for (let i = 0; i < feedResults.length; i++) {
    const result = feedResults[i];
    const feedName = DISCOVERY_FEEDS[i][0];
    if (result.status !== "fulfilled") {
      feedStatus[feedName] = { ok: false, error: String(result.reason?.message || result.reason).slice(0, 180) };
      continue;
    }
    feedStatus[feedName] = { ok: true, count: result.value.rows.length };
    for (const row of result.value.rows) {
      const chainId = String(row?.chainId || "").toLowerCase();
      const tokenAddress = String(row?.tokenAddress || "");
      if (!/^[a-z0-9-]{2,32}$/.test(chainId) || !tokenAddress || tokenAddress.length > 128) continue;
      const key = chainId + ":" + tokenAddress.toLowerCase();
      const current = records.get(key) || {
        chainId, tokenAddress, icon: null, description: "", links: [], sources: []
      };
      if (!current.sources.includes(feedName)) current.sources.push(feedName);
      if (!current.icon && typeof row.icon === "string" && /^https:\/\//i.test(row.icon)) current.icon = row.icon;
      if (!current.description && typeof row.description === "string") current.description = row.description.slice(0, 420);
      if (Array.isArray(row.links) && !current.links.length) current.links = row.links.slice(0, 6);
      records.set(key, current);
    }
  }

  if (!records.size) {
    res.setHeader("Cache-Control", "s-maxage=20, stale-while-revalidate=40");
    return res.status(502).json({ error: "DexScreener kunde inte returnera några upptäcktslistor.", feedStatus, fetchedAt: Date.now() });
  }

  const candidates = [...records.values()].slice(0, limit);
  const byChain = new Map();
  for (const item of candidates) {
    const list = byChain.get(item.chainId) || [];
    list.push(item);
    byChain.set(item.chainId, list);
  }

  const groups = [];
  for (const [chainId, items] of byChain) {
    for (const batch of chunks(items, 30)) groups.push({ chainId, items: batch });
  }
  // Keep the request fan-out bounded; discovery feeds are sampled fairly across chains.
  const selectedGroups = groups.slice(0, 8);
  const pairResults = await Promise.allSettled(selectedGroups.map(async group => {
    const addresses = group.items.map(x => x.tokenAddress);
    const payload = await getJson("/tokens/v1/" + encodeURIComponent(group.chainId) + "/" + addresses.map(encodeURIComponent).join(","));
    return { group, pairs: asArray(payload) };
  }));

  const pairsByToken = new Map();
  const pairErrors = [];
  for (const result of pairResults) {
    if (result.status !== "fulfilled") {
      pairErrors.push(String(result.reason?.message || result.reason).slice(0, 160));
      continue;
    }
    const { group, pairs } = result.value;
    for (const pair of pairs) {
      const baseAddress = String(pair?.baseToken?.address || "").toLowerCase();
      const quoteAddress = String(pair?.quoteToken?.address || "").toLowerCase();
      const matched = group.items.find(x => x.tokenAddress.toLowerCase() === baseAddress || x.tokenAddress.toLowerCase() === quoteAddress);
      if (!matched) continue;
      const key = matched.chainId + ":" + matched.tokenAddress.toLowerCase();
      const list = pairsByToken.get(key) || [];
      list.push(pair);
      pairsByToken.set(key, list);
    }
  }

  const output = [];
  for (const item of candidates) {
    const key = item.chainId + ":" + item.tokenAddress.toLowerCase();
    const pairs = (pairsByToken.get(key) || []).filter(pair => pair && pair.priceUsd && Number.isFinite(Number(pair.priceUsd)));
    if (!pairs.length) continue;
    const now = Date.now();
    const recentPairs = pairs.filter(p => {
      const created = Number(p?.pairCreatedAt || 0);
      return created > 0 && created <= now + 5 * 60 * 1000 && now - created <= 7 * 86400000;
    });
    const pairPool = recentPairs.length ? recentPairs : pairs;
    const pair = pairPool.sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0))[0];
    const tokenIsBase = String(pair.baseToken?.address || "").toLowerCase() === item.tokenAddress.toLowerCase();
    const token = tokenIsBase ? pair.baseToken : pair.quoteToken;
    const txns = pair.txns || {};
    const volume = pair.volume || {};
    const priceChange = pair.priceChange || {};
    const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    output.push({
      chainId: item.chainId,
      tokenAddress: item.tokenAddress,
      name: token?.name || "Unknown token",
      symbol: token?.symbol || "—",
      pairAddress: pair.pairAddress || "",
      dexId: pair.dexId || "",
      url: typeof pair.url === "string" && pair.url.startsWith("https://dexscreener.com/") ? pair.url : null,
      pairCreatedAt: num(pair.pairCreatedAt) || null,
      priceUsd: num(pair.priceUsd),
      liquidityUsd: num(pair.liquidity?.usd),
      volume: { m5: num(volume.m5), h1: num(volume.h1), h6: num(volume.h6), h24: num(volume.h24) },
      txns: {
        m5: { buys: num(txns.m5?.buys), sells: num(txns.m5?.sells) },
        h1: { buys: num(txns.h1?.buys), sells: num(txns.h1?.sells) },
        h6: { buys: num(txns.h6?.buys), sells: num(txns.h6?.sells) },
        h24: { buys: num(txns.h24?.buys), sells: num(txns.h24?.sells) }
      },
      priceChange: { m5: num(priceChange.m5), h1: num(priceChange.h1), h6: num(priceChange.h6), h24: num(priceChange.h24) },
      marketCap: num(pair.marketCap),
      fdv: num(pair.fdv),
      boostsActive: num(pair.boosts?.active),
      icon: item.icon || (typeof pair.info?.imageUrl === "string" && /^https:\/\//i.test(pair.info.imageUrl) ? pair.info.imageUrl : null),
      description: item.description,
      links: item.links,
      sources: item.sources,
      tokenIsBase
    });
  }

  output.sort((a, b) => (b.pairCreatedAt || 0) - (a.pairCreatedAt || 0));
  res.setHeader("Cache-Control", "s-maxage=20, stale-while-revalidate=40");
  return res.status(200).json({
    fetchedAt: Date.now(),
    requestedTokens: candidates.length,
    pairGroupsRequested: selectedGroups.length,
    pairLookupErrors: pairErrors.slice(0, 4),
    feedStatus,
    candidates: output
  });
}
