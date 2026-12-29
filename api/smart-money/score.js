const BASE="https://public-api.birdeye.so";
export default async function handler(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const key=process.env.BIRDEYE_API_KEY;if(!key)return res.status(503).json({configured:false,error:"BIRDEYE_API_KEY saknas i Vercel."});
 const wallets=Array.isArray(req.body?.wallets)?[...new Set(req.body.wallets.map(x=>String(x||"")).filter(x=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)))].slice(0,10):[];
 if(!wallets.length)return res.status(400).json({error:"Ange 1–10 giltiga Solana-wallets."});
 const results=await Promise.all(wallets.map(async wallet=>{
  try{
   const r=await fetch(BASE+"/wallet/v2/pnl/details",{method:"POST",headers:{"X-API-KEY":key,"x-chain":"solana","Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({wallet,duration:"all",position_scope:"cumulative",sort_by:"last_trade",limit:100}),signal:AbortSignal.timeout(10000)});
   const j=await r.json();if(!r.ok||j.success===false)throw new Error(j.message||"Birdeye HTTP "+r.status);
   const d=j.data||{},s=d.summary||{},counts=s.counts||{};
   return {wallet,ok:true,winRate:Number.isFinite(Number(counts.win_rate))?Number(counts.win_rate):null,realizedProfit:Number(s.realized_profit??s.realizedProfit)||0,unrealizedProfit:Number(s.unrealized_profit??s.unrealizedProfit)||0,totalProfit:Number(s.total_profit??s.totalProfit)||0,uniqueTokens:Number(counts.unique_tokens??counts.uniqueTokens)||0,summary:s};
  }catch(e){return {wallet,ok:false,error:String(e.message||e)};}
 }));
 return res.status(200).json({results,fetchedAt:Date.now(),note:"Whole-wallet PnL uses Birdeye cumulative all-history view. Values must be checked against provider plan and response."});
}
