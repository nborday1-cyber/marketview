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


function analyseTrendCandles(raw) {
  const candles = arr(raw).map(row => ({
    time: Number(row?.[0]), open: num(row?.[1]), high: num(row?.[2]),
    low: num(row?.[3]), close: num(row?.[4]), volume: num(row?.[5])
  })).filter(c => c.time > 0 && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 && c.high >= Math.max(c.open,c.close) && c.low <= Math.min(c.open,c.close))
    .sort((a,b)=>a.time-b.time);
  if (candles.length < 30) return { status:"INSUFFICIENT_DATA", candleCount:candles.length, signal:"NO_TRADE", reasons:["Minst 30 giltiga 5-minutersljus krävs för en första trendbedömning."] };
  const closes=candles.map(c=>c.close), volumes=candles.map(c=>c.volume);
  const ema=(values,period)=>{const k=2/(period+1);let value=values.slice(0,period).reduce((s,x)=>s+x,0)/period;for(let i=period;i<values.length;i++)value=values[i]*k+value*(1-k);return value;};
  const changes=closes.slice(1).map((v,i)=>v-closes[i]);
  const gains=changes.slice(-14).map(v=>Math.max(0,v)), losses=changes.slice(-14).map(v=>Math.max(0,-v));
  const avgGain=gains.reduce((s,v)=>s+v,0)/Math.max(1,gains.length), avgLoss=losses.reduce((s,v)=>s+v,0)/Math.max(1,losses.length);
  const rsi=avgLoss===0?100:100-(100/(1+avgGain/avgLoss));
  const tr=candles.slice(1).map((c,i)=>Math.max(c.high-c.low,Math.abs(c.high-candles[i].close),Math.abs(c.low-candles[i].close)));
  const atr=tr.slice(-14).reduce((s,v)=>s+v,0)/Math.max(1,Math.min(14,tr.length));
  const last=candles[candles.length-1], prior=candles.slice(-21,-1);
  const priorHigh=Math.max(...prior.map(c=>c.high)), priorLow=Math.min(...prior.map(c=>c.low));
  const baseVol=volumes.slice(-21,-1).reduce((s,v)=>s+v,0)/Math.max(1,volumes.slice(-21,-1).length);
  const recentVol=volumes.slice(-3).reduce((s,v)=>s+v,0)/3;
  const volumeRatio=baseVol>0?recentVol/baseVol:0;
  const fast=ema(closes,9), slow=ema(closes,21);
  const breakout=last.close>priorHigh, breakdown=last.close<priorLow;
  const bullish=fast>slow&&last.close>fast&&rsi>=52&&rsi<=75;
  const bearish=fast<slow&&last.close<fast&&rsi<=48&&rsi>=25;
  const signal=breakout&&bullish&&volumeRatio>=1.25?"BULLISH_BREAKOUT":breakdown&&bearish&&volumeRatio>=1.25?"BEARISH_BREAKDOWN":bullish?"BULLISH_TREND":bearish?"BEARISH_TREND":"NO_TRADE";
  const reasons=[];
  if(volumeRatio<1.25)reasons.push("Volymen bekräftar ännu inte rörelsen.");
  if(!breakout&&!breakdown)reasons.push("Ingen bekräftad 20-candles range-breakout.");
  if(rsi>75||rsi<25)reasons.push("RSI är extremt; undvik att jaga rörelsen.");
  if(signal==="NO_TRADE"&&!reasons.length)reasons.push("Trendvillkoren är inte samstämmiga.");
  return {status:"OK",signal,candleCount:candles.length,lastCandleAt:last.time,indicators:{ema9:fast,ema21:slow,rsi14:rsi,atr14:atr,volumeRatio20:volumeRatio,rangeHigh20:priorHigh,rangeLow20:priorLow},reasons,executionEligible:false,note:"Snapshotbaserad trendanalys, inte en validerad strategi eller sannolikhet. Kräver separat säkerhetskontroll och out-of-sample-test."};
}

async function trendAnalysis(req,res) {
  const network=String(req.query?.network||"").toLowerCase();
  const pool=String(req.query?.pool||"");
  const validPool=network==="solana"?/^[1-9A-HJ-NP-Za-km-z]{32,64}$/.test(pool):/^0x[0-9a-fA-F]{40}$/.test(pool);\n  if(!NETWORKS.includes(network)||!validPool)return res.status(400).json({error:"Ogiltigt network eller pool."});
  try {
    const payload=await getJson("/networks/"+network+"/pools/"+encodeURIComponent(pool)+"/ohlcv/minute?aggregate=5&limit=100&currency=usd&token=base");
    const rows=payload?.data?.attributes?.ohlcv_list;
    if(!Array.isArray(rows))return res.status(502).json({error:"OHLCV-data saknas från GeckoTerminal."});
    const analysis=analyseTrendCandles(rows);
    res.setHeader("Cache-Control","s-maxage=10, stale-while-revalidate=20");
    return res.status(200).json({network,pool,fetchedAt:Date.now(),source:"GeckoTerminal OHLCV",timeframe:"5m",analysis});
  } catch(error) {
    return res.status(502).json({error:"Trenddata kunde inte hämtas.",detail:String(error?.message||error).slice(0,160)});
  }
}

export default async function handler(req, res) {
  if (String(req.query?.mode || "") === "trend") {\n    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }\n    return trendAnalysis(req, res);\n  }\n  if (req.method !== "GET") {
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
