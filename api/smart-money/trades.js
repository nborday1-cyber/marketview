const BASE="https://public-api.birdeye.so";
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}
 const key=process.env.BIRDEYE_API_KEY;if(!key)return res.status(503).json({configured:false,error:"BIRDEYE_API_KEY saknas i Vercel."});
 const address=String(req.query?.address||"");if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))return res.status(400).json({error:"Ogiltig Solana wallet-adress."});
 const after=Math.max(1,Math.min(Math.floor(Date.now()/1000),Number(req.query?.after_time)||Math.floor(Date.now()/1000)-300));
 const q=new URLSearchParams({address,tx_type:"swap",after_time:String(after),limit:"100",ui_amount_mode:"scaled"});
 try{
  const r=await fetch(BASE+"/trader/txs/seek_by_time?"+q.toString(),{headers:{"X-API-KEY":key,"x-chain":"solana",Accept:"application/json"},signal:AbortSignal.timeout(9000)});
  const body=await r.text();if(!r.ok)return res.status(r.status).json({error:"Birdeye HTTP "+r.status+": "+body.slice(0,160)});
  const j=JSON.parse(body);if(j.success===false)return res.status(502).json({error:j.message||"Birdeye transaction API error"});
  const data=j.data||{},items=Array.isArray(data.items)?data.items:[];
  const trades=items.map(x=>({owner:x.owner,txHash:x.tx_hash,txIndex:x.tx_index,insIndex:x.ins_index,innerInsIndex:x.inner_ins_index,time:Number(x.block_unix_time)||0,volumeUsd:Number(x.volume_usd)||0,base:x.base?{address:x.base.address,symbol:x.base.symbol,uiAmount:Number(x.base.ui_amount)||0,typeSwap:x.base.type_swap,price:Number(x.base.price)||Number(x.base.nearest_price)||0,changeAmount:Number(x.base.change_amount)||0}:null,quote:x.quote?{address:x.quote.address,symbol:x.quote.symbol,uiAmount:Number(x.quote.ui_amount)||0,typeSwap:x.quote.type_swap,price:Number(x.quote.price)||Number(x.quote.nearest_price)||0,changeAmount:Number(x.quote.change_amount)||0}:null})).filter(x=>x.txHash&&x.time);
  res.setHeader("Cache-Control","no-store");
  return res.status(200).json({configured:true,address,trades,hasNext:!!data.hasNext,fetchedAt:Date.now()});
 }catch(e){return res.status(502).json({error:String(e.message||e)});}
}
