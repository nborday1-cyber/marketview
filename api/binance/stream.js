const BASES = ["https://data-api.binance.vision","https://api.binance.com","https://api-gcp.binance.com","https://api1.binance.com","https://api2.binance.com","https://api3.binance.com","https://api4.binance.com"];
export default async function handler(req,res) {
  const q=req.query||{};
  const symbol=String(q.symbol||"BTCUSDT").toUpperCase().slice(0,24);
  const interval=String(q.interval||"1h").slice(0,8);
  const errors=[];
  for(const base of BASES) {
    try {
      const r=await fetch(`${base}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=2`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(6500)});
      const body=await r.text();
      if(!r.ok) throw new Error(`${base} HTTP ${r.status}`);
      const bars=JSON.parse(body);
      if(!bars.length) throw new Error("No candle data");
      const k=bars[bars.length-1];
      const item={time:Math.floor(Number(k[0])/1000),open:k[1],high:k[2],low:k[3],close:k[4],volume:k[5],closed:Date.now()>=Number(k[6])};
      res.setHeader("Content-Type","text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control","no-cache, no-transform");
      res.setHeader("Connection","keep-alive");
      res.status(200).send("retry: 5000\\n"+"data: "+JSON.stringify(item)+"\\n\\n");
      return;
    } catch(e) { errors.push(String(e.message||e)); }
  }
  res.setHeader("Content-Type","text/event-stream; charset=utf-8");
  res.status(200).send("retry: 10000\\n"+"event: error\\n"+"data: "+JSON.stringify({error:errors.join(" | ")})+"\\n\\n");
}