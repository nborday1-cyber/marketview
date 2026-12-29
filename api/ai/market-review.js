export default async function handler(req,res) {
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
  const key=process.env.AI_GATEWAY_API_KEY,model=process.env.MARKETVIEW_AI_MODEL;
  if(!key||!model)return res.status(503).json({error:"AI Gateway is not configured. Add AI_GATEWAY_API_KEY and MARKETVIEW_AI_MODEL in Vercel."});
  const body=typeof req.body==="string"?(()=>{try{return JSON.parse(req.body)}catch{return {}}})():(req.body||{});
  const symbol=String(body.symbol||"").slice(0,20),timeframe=String(body.timeframe||"").slice(0,8);
  const bars=Array.isArray(body.bars)?body.bars.slice(-120):[];
  if(!/^[A-Z0-9.^:_-]{1,20}$/.test(symbol)||!["1m","5m","15m","1h","4h","1d","1w","1mo"].includes(timeframe)||bars.length<30)
    return res.status(400).json({error:"Provide a valid instrument, timeframe and at least 30 candles."});
  const clean=bars.map(b=>({time:Number(b.time),open:Number(b.open),high:Number(b.high),low:Number(b.low),close:Number(b.close),volume:Number(b.volume)||0}))
    .filter(b=>Number.isFinite(b.time)&&[b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0));
  if(clean.length<30)return res.status(400).json({error:"Insufficient valid candles."});
  const latest=clean.at(-1),ageSeconds=Math.max(0,Math.floor(Date.now()/1000)-latest.time);
  if(ageSeconds>(timeframe==="1m"?180:timeframe==="5m"?600:timeframe==="15m"?1800:86400))
    return res.status(409).json({error:"The supplied price history is stale. AI review blocked."});
  const prompt={symbol,timeframe,candles:clean,latestAgeSeconds:ageSeconds,source:String(body.source||"not supplied").slice(0,80),historicalLearning:body.learning&&typeof body.learning==="object"?body.learning:null};
  try{
    const response=await fetch("https://ai-gateway.vercel.sh/v1/chat/completions",{
      method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify({model,temperature:0.15,max_tokens:900,messages:[
        {role:"system",content:"You are MarketView's cautious market research reviewer. Analyze only the supplied OHLCV data and supplied historical-learning summary. Never invent news, fundamentals, order-book data, current prices, or probabilities. Do not provide a trade instruction or claim a win probability. State the observed trend, momentum, volatility, key price levels derivable from supplied candles, what would invalidate the view, missing evidence, and whether the correct action is WAIT. Explain that this is a model-assisted interpretation, not a validated strategy. If data is insufficient or stale, say so and recommend WAIT."},
        {role:"user",content:"Review this verified MarketView dataset. Return concise Swedish Markdown with sections: Lägesbild, Stöd och motstånd, Risker/invalidering, Vad saknas, Slutsats. Dataset: "+JSON.stringify(prompt)}
      ]}),
      signal:AbortSignal.timeout(20000)
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)return res.status(502).json({error:data.error?.message||"AI Gateway request failed."});
    const text=String(data.choices?.[0]?.message?.content||"").slice(0,8000);
    if(!text)return res.status(502).json({error:"AI Gateway returned an empty review."});
    res.setHeader("Cache-Control","no-store, max-age=0");
    return res.status(200).json({model,review:text,generatedAt:new Date().toISOString(),dataAgeSeconds:ageSeconds});
  }catch(error){return res.status(502).json({error:"AI review unavailable: "+String(error?.message||error).slice(0,180)});}
}
