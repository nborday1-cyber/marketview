const BASE="https://public-api.birdeye.so";
const arr=x=>Array.isArray(x)?x:Array.isArray(x?.items)?x.items:[];
async function getJson(path,key){const r=await fetch(BASE+path,{headers:{"X-API-KEY":key,"x-chain":"solana",Accept:"application/json"},signal:AbortSignal.timeout(10000)});const body=await r.text();if(!r.ok)throw new Error("Birdeye HTTP "+r.status+": "+body.slice(0,180));const j=JSON.parse(body);if(j.success===false)throw new Error(j.message||"Birdeye API error");return j.data??j;}
async function leaderboard(req,res,key){
 // Free Standard plan: use the public trending-token feed, not the paid Smart Money feed.
 const tokenLimit=Math.max(5,Math.min(5,Number(req.query?.tokens)||5)),walletLimit=Math.max(10,Math.min(100,Number(req.query?.wallets)||100));
 const data=await getJson("/defi/token_trending?sort_by=volume24hUSD&sort_type=desc&offset=0&limit="+Math.min(20,tokenLimit),key);
 const tokens=arr(data?.tokens??data).filter(x=>x&&typeof (x.address||x.token)==="string").slice(0,tokenLimit);
 const results=new Array(tokens.length);let cursor=0;
 // Standard plan is rate-limited; serialize calls and keep the request count low.
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i],address=t.address||t.token;
  if(i>0||true)await new Promise(resolve=>setTimeout(resolve,1100));
  try{const q=new URLSearchParams({address,time_frame:"7d",sort_by:"realized_pnl",sort_type:"desc",limit:"10"});results[i]={token:t,traders:arr(await getJson("/defi/v2/tokens/top_traders?"+q,key))};}
  catch(e){results[i]={error:String(e.message||e)};}
 }
 const map=new Map();let tokenErrors=0;
 for(const z of results){if(!z||z.error){tokenErrors++;continue;}for(const t of z.traders){const owner=String(t.owner||t.wallet||"");if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner))continue;const w=map.get(owner)||{address:owner,tokenCount:0,tokenTrades:[],realizedPnlByToken:0,volumeUsd:0,tags:new Set()};w.tokenCount++;w.realizedPnlByToken+=Number(t.realizedPnl??t.realized_pnl??0)||0;w.volumeUsd+=Number(t.volumeUsd??t.volume_usd??0)||0;for(const tag of Array.isArray(t.tags)?t.tags:[])w.tags.add(String(tag).toLowerCase());w.tokenTrades.push({token:z.token.address||z.token.token,symbol:z.token.symbol||z.token.name||"Token",realizedPnl:Number(t.realizedPnl??t.realized_pnl??0)||0,volumeUsd:Number(t.volumeUsd??t.volume_usd??0)||0});map.set(owner,w);}}
 const wallets=[...map.values()].map(w=>({...w,tags:[...w.tags],riskTagged:[...w.tags].some(t=>["dev","bundler","sniper","insider"].includes(t))})).sort((a,b)=>b.tokenCount-a.tokenCount||b.realizedPnlByToken-a.realizedPnlByToken||b.volumeUsd-a.volumeUsd).slice(0,walletLimit).map((w,i)=>({...w,rank:i+1,watchEligible:w.tokenCount>=2&&!w.riskTagged}));
 res.setHeader("Cache-Control","s-maxage=60, stale-while-revalidate=120");return res.status(200).json({configured:true,planMode:"standard_free",fetchedAt:Date.now(),tokenCount:tokens.length,tokenErrors,tokenErrorsDetail:results.filter(z=>z&&z.error).slice(0,5).map(z=>z.error),wallets,tokens:tokens.map(t=>({token:t.address||t.token,symbol:t.symbol||t.name||"Token",volume24hUsd:Number(t.volume24hUSD??t.v24hUSD??0)||0,liquidity:Number(t.liquidity)||0})),note:"Gratisläge: wallets hämtas från top traders för trendande tokens. Detta är inte en global top-100-ranking och ersätter inte full wallet-PnL-verifiering. Endast kandidater som syns på minst två tokens kan demo-bevakas."});
}
async function score(req,res,key){
 return res.status(403).json({error:"Wallet PnL Details kräver en betald Birdeye-plan. Gratisläget använder token Top Traders som en preliminär signal och markerar inte wallets som PnL-verifierade."});
}
async function trades(req,res,key){
 const address=String(req.query?.address||"");if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))return res.status(400).json({error:"Ogiltig Solana wallet-adress."});
 const after=Math.max(1,Math.min(Math.floor(Date.now()/1000),Number(req.query?.after_time)||Math.floor(Date.now()/1000)-300)),q=new URLSearchParams({address,tx_type:"swap",after_time:String(after),limit:"100",ui_amount_mode:"scaled"});
 const d=await getJson("/trader/txs/seek_by_time?"+q,key),items=arr(d);
 const normalized=items.map(x=>({owner:x.owner,txHash:x.tx_hash,txIndex:x.tx_index,insIndex:x.ins_index,innerInsIndex:x.inner_ins_index,time:Number(x.block_unix_time)||0,volumeUsd:Number(x.volume_usd)||0,base:x.base?{address:x.base.address,symbol:x.base.symbol,uiAmount:Number(x.base.ui_amount)||0,typeSwap:x.base.type_swap,price:Number(x.base.price)||Number(x.base.nearest_price)||0,changeAmount:Number(x.base.change_amount)||0}:null,quote:x.quote?{address:x.quote.address,symbol:x.quote.symbol,uiAmount:Number(x.quote.ui_amount)||0,typeSwap:x.quote.type_swap,price:Number(x.quote.price)||Number(x.quote.nearest_price)||0,changeAmount:Number(x.quote.change_amount)||0}:null})).filter(x=>x.txHash&&x.time);
 res.setHeader("Cache-Control","no-store");return res.status(200).json({configured:true,address,trades:normalized,hasNext:!!d.hasNext,fetchedAt:Date.now()});
}
export default async function handler(req,res){
 const key=process.env.BIRDEYE_API_KEY;if(!key)return res.status(503).json({configured:false,error:"BIRDEYE_API_KEY saknas i Vercel. Lägg till en Birdeye API-nyckel för att aktivera wallet tracking."});
 try{const mode=String(req.query?.mode||"leaderboard");if(mode==="leaderboard"&&req.method==="GET")return await leaderboard(req,res,key);if(mode==="trades"&&req.method==="GET")return await trades(req,res,key);if(mode==="score"&&req.method==="POST")return await score(req,res,key);res.setHeader("Allow","GET, POST");return res.status(405).json({error:"Use mode=leaderboard|trades (GET) or mode=score (POST)."});}catch(e){return res.status(502).json({error:String(e.message||e)});}
}
