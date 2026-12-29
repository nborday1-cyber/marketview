const TIMEFRAMES = {
  "1m": { multiplier: 1, timespan: "minute", alpaca: "1Min" },
  "5m": { multiplier: 5, timespan: "minute", alpaca: "5Min" },
  "15m": { multiplier: 15, timespan: "minute", alpaca: "15Min" },
  "1h": { multiplier: 1, timespan: "hour", alpaca: "1Hour" },
  "4h": { multiplier: 4, timespan: "hour", alpaca: "1Hour" },
  "1d": { multiplier: 1, timespan: "day", alpaca: "1Day" }
};
const INDEX_TICKERS = { SPX: "I:SPX", NDX: "I:NDX", DJI: "I:DJI", VIX: "I:VIX" };
const finite = n => Number.isFinite(Number(n));
function validBars(rows) {
  return (Array.isArray(rows) ? rows : []).map(x => ({
    time: Math.floor(new Date(x.t || x.timestamp).getTime() / 1000),
    open: Number(x.o ?? x.open), high: Number(x.h ?? x.high),
    low: Number(x.l ?? x.low), close: Number(x.c ?? x.close),
    volume: Number(x.v ?? x.volume ?? 0)
  })).filter(x => finite(x.time) && x.time > 0 &&
    [x.open,x.high,x.low,x.close].every(v => finite(v) && v > 0) &&
    x.high >= Math.max(x.open,x.close) && x.low <= Math.min(x.open,x.close))
    .sort((a,b) => a.time-b.time);
}
export default async function handler(req,res) {
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).json({error:"Method not allowed"}); }
  const symbol = String(req.query?.symbol || "").trim().toUpperCase();
  const timeframe = String(req.query?.timeframe || "5m");
  const assetType = String(req.query?.assetType || "equity");
  const tf = TIMEFRAMES[timeframe];
  if (!/^[A-Z0-9.^:_-]{1,20}$/.test(symbol) || !tf || !["equity","index","etf"].includes(assetType))
    return res.status(400).json({error:"Invalid symbol, assetType or timeframe."});
  const now = Date.now(), from = new Date(now - (timeframe === "1d" ? 550 : 30) * 86400000).toISOString();
  try {
    if (assetType === "index" || INDEX_TICKERS[symbol]) {
      const key = process.env.MASSIVE_API_KEY;
      if (!key) return res.status(503).json({error:"Indexdata kräver MASSIVE_API_KEY med rätt indexbehörighet.",provider:"Massive"});
      const ticker = INDEX_TICKERS[symbol] || (symbol.startsWith("I:") ? symbol : null);
      if (!ticker) return res.status(400).json({error:"Unsupported index ticker."});
      const multiplier = tf.multiplier, timespan = tf.timespan;
      const start = new Date(now - (timeframe === "1d" ? 550 : 30) * 86400000).toISOString().slice(0,10);
      const end = new Date(now).toISOString().slice(0,10);
      const url = new URL("https://api.massive.com/v2/aggs/ticker/"+encodeURIComponent(ticker)+"/range/"+multiplier+"/"+timespan+"/"+start+"/"+end);
      url.searchParams.set("adjusted","true");url.searchParams.set("sort","asc");url.searchParams.set("limit","50000");url.searchParams.set("apiKey",key);
      const r=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});
      const payload=await r.json().catch(()=>({}));
      if(!r.ok || payload.status==="ERROR") return res.status(502).json({error:payload.error||payload.message||"Massive index request failed."});
      const bars=validBars((payload.results||[]).map(x=>({t:x.t,o:x.o,h:x.h,l:x.l,c:x.c,v:x.v})));
      if(bars.length<30) return res.status(502).json({error:"Too few index bars returned.",provider:"Massive",bars:bars.length});
      const latest=bars[bars.length-1],ageSeconds=Math.max(0,Math.floor(now/1000)-latest.time);
      res.setHeader("Cache-Control","no-store, max-age=0");
      return res.status(200).json({symbol,assetType,provider:"Massive",feed:"licensed index aggregates",timeframe,bars:bars.slice(-1000),latestPrice:latest.close,latestTradeAt:latest.time,ageSeconds,stale:ageSeconds>(timeframe==="1m"?180:timeframe==="5m"?600:3600),marketClock:"not supplied by provider"});
    }
    const key=process.env.ALPACA_API_KEY_ID,secret=process.env.ALPACA_API_SECRET_KEY;
    if(!key||!secret) return res.status(503).json({error:"Server market data is not configured. Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY in Vercel.",provider:"Alpaca"});
    const feed=String(process.env.ALPACA_DATA_FEED||"iex").toLowerCase()==="sip"?"sip":"iex";
    const base="https://data.alpaca.markets/v2/stocks/"+encodeURIComponent(symbol);
    const headers={"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret,Accept:"application/json"};
    const [barsResponse,snapshotResponse,clockResponse]=await Promise.all([
      fetch(base+"/bars?timeframe="+encodeURIComponent(tf.alpaca)+"&start="+encodeURIComponent(from)+"&limit=1000&adjustment=raw&feed="+feed,{headers,signal:AbortSignal.timeout(12000)}),
      fetch(base+"/snapshot?feed="+feed,{headers,signal:AbortSignal.timeout(9000)}),
      fetch("https://api.alpaca.markets/v2/clock",{headers,signal:AbortSignal.timeout(7000)})
    ]);
    const [barsPayload,snapshot,clock]=await Promise.all([barsResponse.json().catch(()=>({})),snapshotResponse.json().catch(()=>({})),clockResponse.json().catch(()=>({}))]);
    if(!barsResponse.ok) return res.status(barsResponse.status===401||barsResponse.status===403?503:502).json({error:barsPayload.message||"Alpaca historical data request failed.",provider:"Alpaca",feed});
    if(!snapshotResponse.ok) return res.status(502).json({error:snapshot.message||"Alpaca latest snapshot unavailable.",provider:"Alpaca",feed});
    const bars=validBars(barsPayload.bars||[]);
    if(bars.length<30) return res.status(502).json({error:"Too few valid Alpaca candles.",provider:"Alpaca",feed,bars:bars.length});
    const latestTrade=snapshot.latestTrade||{},latestPrice=Number(latestTrade.p),tradeAt=latestTrade.t?Math.floor(new Date(latestTrade.t).getTime()/1000):bars.at(-1).time;
    const ageSeconds=Math.max(0,Math.floor(now/1000)-tradeAt),marketOpen=clock.is_open===true;
    const freshnessLimit=feed==="sip"?45:120;
    const stale=marketOpen&&ageSeconds>freshnessLimit;
    res.setHeader("Cache-Control","no-store, max-age=0");
    return res.status(200).json({symbol,assetType,provider:"Alpaca",feed,timeframe,bars,latestPrice:finite(latestPrice)&&latestPrice>0?latestPrice:bars.at(-1).close,latestTradeAt:tradeAt,ageSeconds,marketOpen,stale,quote:snapshot.latestQuote?{bid:Number(snapshot.latestQuote.bp),ask:Number(snapshot.latestQuote.ap)}:null,warning:feed==="iex"?"IEX is a single-exchange feed, not consolidated US SIP coverage.":null});
  } catch(error) {
    res.setHeader("Cache-Control","no-store, max-age=0");
    return res.status(502).json({error:"Market data provider unavailable: "+String(error?.message||error).slice(0,220)});
  }
}
