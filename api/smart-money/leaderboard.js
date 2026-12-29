const BASE = "https://public-api.birdeye.so";
const timeout = ms => AbortSignal.timeout(ms);
async function getJson(path, key) {
  const r = await fetch(BASE + path, { headers: { "X-API-KEY": key, "x-chain": "solana", Accept: "application/json" }, signal: timeout(10000) });
  const body = await r.text();
  if (!r.ok) throw new Error("Birdeye HTTP " + r.status + ": " + body.slice(0, 180));
  const j = JSON.parse(body);
  if (j.success === false) throw new Error(j.message || "Birdeye API error");
  return j.data ?? j;
}
function arr(x) { return Array.isArray(x) ? x : Array.isArray(x?.items) ? x.items : []; }
async function pool(items, size, fn) {
  const out = new Array(items.length); let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) { const i = cursor++; try { out[i] = await fn(items[i], i); } catch (e) { out[i] = { _error: String(e.message || e) }; } }
  }));
  return out;
}
export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }
  const key = process.env.BIRDEYE_API_KEY;
  if (!key) return res.status(503).json({ configured: false, error: "BIRDEYE_API_KEY saknas i Vercel. Lägg till en Birdeye API-nyckel för att aktivera wallet discovery." });
  const interval = ["1d","7d","30d"].includes(String(req.query?.interval)) ? String(req.query.interval) : "7d";
  const tokenLimit = Math.max(5, Math.min(20, Number(req.query?.tokens) || 20));
  const walletLimit = Math.max(10, Math.min(100, Number(req.query?.wallets) || 100));
  try {
    const tokensData = await getJson("/smart-money/v1/token/list?sort_by=net_flow&sort_type=desc&trader_style=all&interval="+interval+"&limit="+tokenLimit, key);
    const tokens = arr(tokensData).filter(x => x && typeof x.token === "string").slice(0, tokenLimit);
    if (!tokens.length) return res.status(200).json({ configured:true, fetchedAt:Date.now(), interval, tokens:[], wallets:[], note:"Birdeye returnerade inga smart-money-tokenkandidater." });
    const traderResults = await pool(tokens, 4, async token => {
      const q = new URLSearchParams({ address:token.token, time_frame:interval==="1d"?"7d":interval, sort_by:"realized_pnl", sort_type:"desc", limit:"10" });
      const d = await getJson("/defi/v2/tokens/top_traders?"+q.toString(), key);
      return { token, traders:arr(d) };
    });
    const map = new Map(); let tokenErrors=0;
    for (const result of traderResults) {
      if (!result || result._error) { tokenErrors++; continue; }
      for (const t of result.traders) {
        const owner=String(t.owner||"");
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) continue;
        const row=map.get(owner)||{ address:owner, tokenCount:0, tokenTrades:[], realizedPnlByToken:0, volumeUsd:0, tags:new Set() };
        row.tokenCount++; row.realizedPnlByToken+=Number(t.realizedPnl??t.realized_pnl??0)||0;
        row.volumeUsd+=Number(t.volumeUsd??t.volume_usd??0)||0;
        for(const tag of (Array.isArray(t.tags)?t.tags:[])) row.tags.add(String(tag).toLowerCase());
        row.tokenTrades.push({ token:result.token.token, symbol:result.token.symbol||result.token.name||"Token", realizedPnl:Number(t.realizedPnl??t.realized_pnl??0)||0, volumeUsd:Number(t.volumeUsd??t.volume_usd??0)||0, tags:Array.isArray(t.tags)?t.tags:[] });
        map.set(owner,row);
      }
    }
    const wallets=[...map.values()].map(w=>({...w,tags:[...w.tags],riskTagged:[...w.tags].some(t=>["dev","bundler","sniper","insider"].includes(t))}))
      .sort((a,b)=>b.tokenCount-a.tokenCount||b.realizedPnlByToken-a.realizedPnlByToken||b.volumeUsd-a.volumeUsd).slice(0,walletLimit)
      .map((w,i)=>({...w,rank:i+1}));
    res.setHeader("Cache-Control","s-maxage=45, stale-while-revalidate=90");
    return res.status(200).json({ configured:true, fetchedAt:Date.now(), interval, tokenCount:tokens.length, tokenErrors, wallets, tokens:tokens.map(t=>({token:t.token,symbol:t.symbol||t.name||"Token",netFlow:Number(t.net_flow)||0,smartTraders:Number(t.smart_traders_no)||0,buyUsd:Number(t.volume_buy_usd)||0,sellUsd:Number(t.volume_sell_usd)||0})) , note:"Kandidatlista från top traders per smart-money-token. Inte en global top-100-ranking; walletens fullständiga PnL måste verifieras separat innan den godkänns för kopiering." });
  } catch(e) { return res.status(502).json({ configured:true, error:String(e.message||e) }); }
}
