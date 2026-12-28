const BASES = ["https://data-api.binance.vision","https://api.binance.com","https://api-gcp.binance.com","https://api1.binance.com","https://api2.binance.com","https://api3.binance.com","https://api4.binance.com"];
export default async function handler(req,res) {
  const q=req.query||{};
  const symbol=String(q.symbol||"BTCUSDT").toUpperCase().slice(0,24);
  const interval=String(q.interval||"1h").slice(0,8);
  const limit=String(q.limit||"500").slice(0,4);
  const errors=[];
  for(const base of BASES) {
    try {
      const r=await fetch(`${base}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${encodeURIComponent(limit)}`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(6500)});
      const body=await r.text();
      if(!r.ok) throw new Error(`${base} HTTP ${r.status}: ${body.slice(0,140)}`);
      res.setHeader("Cache-Control","s-maxage=2, stale-while-revalidate=5");
      res.status(200).send(body);
      return;
    } catch(e) { errors.push(String(e.message||e)); }
  }
  res.status(502).json({error:"Binance kunde inte nås: "+errors.slice(-3).join(" | ")});
}