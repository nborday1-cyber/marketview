#!/usr/bin/env node
/**
 * Crypto 1h short-term reversal benchmark. Research only; never places orders. Reproducible benchmark version 2.
 * Signal uses completed candle returns and ATR; entries occur next candle open.
 */
import fs from 'node:fs/promises';

const BASES=['https://data-api.binance.vision','https://api.binance.com'];
const SYMBOLS=(process.env.MV_REV_SYMBOLS||'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,LINKUSDT,LTCUSDT').split(',').map(s=>s.trim().toUpperCase()).filter(Boolean);
const YEARS=Math.min(5,Math.max(1,Number(process.env.MV_REV_YEARS)||5));
const FEE=Number(process.env.MV_FEE_PER_SIDE??0.001),SLIP=Number(process.env.MV_SLIPPAGE_PER_SIDE??0.0002);
const START=10000;
const HOUR=3600000;
const variants=[
 {id:'rev_z15_h2',z:1.5,hold:2,stopAtr:1.25,targetAtr:1.25,regime:false},
 {id:'rev_z20_h2',z:2,hold:2,stopAtr:1.25,targetAtr:1.25,regime:false},
 {id:'rev_z25_h2',z:2.5,hold:2,stopAtr:1.25,targetAtr:1.25,regime:false},
 {id:'rev_z15_h4',z:1.5,hold:4,stopAtr:1.5,targetAtr:1.5,regime:false},
 {id:'rev_z20_h4',z:2,hold:4,stopAtr:1.5,targetAtr:1.5,regime:false},
 {id:'rev_z25_h4',z:2.5,hold:4,stopAtr:1.5,targetAtr:1.5,regime:false},
 {id:'rev_z15_h4_4hfilter',z:1.5,hold:4,stopAtr:1.5,targetAtr:1.5,regime:true},
 {id:'rev_z20_h4_4hfilter',z:2,hold:4,stopAtr:1.5,targetAtr:1.5,regime:true},
 {id:'rev_z25_h4_4hfilter',z:2.5,hold:4,stopAtr:1.5,targetAtr:1.5,regime:true}
];
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
function std(a){const m=avg(a);return Math.sqrt(avg(a.map(x=>(x-m)**2)));}
function atr(bars,i,n=14){let sum=0;for(let j=i-n+1;j<=i;j++){const p=bars[j-1];sum+=Math.max(bars[j].high-bars[j].low,Math.abs(bars[j].high-p.close),Math.abs(bars[j].low-p.close));}return sum/n;}
function signalAt(bars,i,v){
 if(!Array.isArray(bars)||!Number.isInteger(i)||i<220||i>=bars.length)return null;
 const current=bars[i],previous=bars[i-1];
 if(!current||!previous||![current.open,current.high,current.low,current.close,previous.close].every(Number.isFinite)||current.low<=0||current.high<current.low||current.close<=0||previous.close<=0)return null;
 if(i<220)return null;
 const returns=[];for(let j=i-24;j<i;j++){const a=bars[j-1].close,b=bars[j].close;if(a<=0||b<=0)return null;returns.push(Math.log(b/a));}
 const sd=std(returns);if(!(sd>0))return null;
 const last=Math.log(bars[i].close/bars[i-1].close),z=last/sd;
 if(Math.abs(z)<v.z)return null;
 const side=z>0?'SHORT':'LONG';
 if(v.regime){
  // Lagged four-hour return proxy: compare completed hourly closes only.
  const c=bars[i-1].close,old=bars[i-1-4].close;
  if(side==='LONG'&&c<old)return null;
  if(side==='SHORT'&&c>old)return null;
 }
 const a=atr(bars,i);
 if(!(a>0))return null;
 return {side,z,atr:a};
}
function simulate(bars,v,from,to,fee=FEE,slip=SLIP){
 const trades=[];let i=Math.max(from,220),busyUntil=-1;
 const end=Math.min(to,bars.length-2);
 while(i<end){
  if(i<=busyUntil){i++;continue;}
  const sig=signalAt(bars,i,v);if(!sig){i++;continue;}
  const entryIndex=i+1,entry=bars[entryIndex].open,dir=sig.side==='LONG'?1:-1;
  const risk=sig.atr*v.stopAtr,stop=entry-dir*risk,target=entry+dir*risk*(v.targetAtr/v.stopAtr);
  if(!(entry>0&&risk>0)){i++;continue;}
  let exitIndex=Math.min(entryIndex+v.hold,end),reason='time',exit=bars[exitIndex].close;
  for(let j=entryIndex;j<=Math.min(entryIndex+v.hold,end);j++){
   const b=bars[j],hitStop=dir===1?b.low<=stop:b.high>=stop,hitTarget=dir===1?b.high>=target:b.low<=target;
   if(hitStop||hitTarget){exitIndex=j;reason=hitStop?'stop':'target';exit=hitStop?stop:target;break;}
  }
  if(reason==='time')exit=bars[exitIndex].close;
  const entryPx=entry*(1+dir*slip),exitPx=exit*(1-dir*slip);
  const gross=dir*(exitPx-entryPx)/entryPx,net=gross-2*fee;
  trades.push({symbol:'',variant:v.id,side:sig.side,signalTime:bars[i].time,entryTime:bars[entryIndex].time,exitTime:bars[exitIndex].time,entry,stop,target,exit,exitReason:reason,z:sig.z,grossPct:gross*100,netPct:net*100,pnl:START*net,stopDistancePct:risk/entry,rMultiple:net/(risk/entry)});
  busyUntil=exitIndex;i=exitIndex+1;
 }
 return trades;
}
function metrics(trades){
 const sorted=[...trades].sort((a,b)=>a.exitTime-b.exitTime);let eq=START,peak=START,dd=0,w=0,gw=0,gl=0,net=0;
 for(const t of sorted){const pnl=START*t.netPct/100;eq+=pnl;net+=pnl;peak=Math.max(peak,eq);dd=Math.max(dd,(peak-eq)/peak);if(pnl>0){w++;gw+=pnl;}else gl-=pnl;}
 const avgWin=w?gw/w:0,losses=sorted.length-w,avgLoss=losses?gl/losses:0;
 return {trades:sorted.length,winRatePct:sorted.length?w/sorted.length*100:0,profitFactor:gl?gw/gl:(gw?99:0),netUsd:net,returnPct:net/START*100,maxDrawdownPct:dd*100,avgWinUsd:avgWin,avgLossUsd:avgLoss,expectancyUsd:sorted.length?net/sorted.length:0};
}
function portfolio(trades,riskPct=0.001,maxOpen=6,maxGross=0.9){
 const ordered=[...trades].sort((a,b)=>a.entryTime-b.entryTime||a.exitTime-b.exitTime);
 let equity=START,peak=START,maxDD=0,gw=0,gl=0,wins=0,executed=0,skipped=0;const active=[];
 const settle=t=>{for(let k=active.length-1;k>=0;k--)if(active[k].exitTime<=t){const p=active.splice(k,1)[0];equity+=p.pnl;executed++;if(p.pnl>0){wins++;gw+=p.pnl;}else gl-=p.pnl;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);}};
 for(const t of ordered){settle(t.entryTime);if(active.length>=maxOpen){skipped++;continue;}const risk=equity*riskPct,notional=Math.min(equity*maxGross-active.reduce((s,x)=>s+x.notional,0),risk/Math.max(0.00001,t.stopDistancePct));if(notional<=0){skipped++;continue;}const pnl=notional*(t.netPct/100);active.push({exitTime:t.exitTime,pnl,notional});}
 settle(Infinity);
 return {trades:executed,skipped,winRatePct:executed?wins/executed*100:0,profitFactor:gl?gw/gl:(gw?99:0),netUsd:equity-START,maxDrawdownPct:maxDD*100};
}
function completedHourEnd(now=Date.now()){return Math.floor(now/HOUR)*HOUR-1;}
async function fetchBars(symbol){
 const end=completedHourEnd(),start=end-YEARS*365.25*24*HOUR,rows=[];let cursor=start;
 while(cursor<end){
  const q=new URLSearchParams({symbol,interval:'1h',startTime:String(Math.floor(cursor)),endTime:String(end),limit:'1000'});let payload,last;
  for(const base of BASES){try{const r=await fetch(base+'/api/v3/klines?'+q,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);payload=await r.json();break;}catch(e){last=e;}}
  if(!Array.isArray(payload))throw Error(last?.message||'Binance history unavailable');
  if(!payload.length)break;
  for(const k of payload)rows.push({time:+k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]});
  const next=+payload.at(-1)[0]+HOUR;if(next<=cursor)break;cursor=next;await new Promise(r=>setTimeout(r,90));
 }
 return [...new Map(rows.map(x=>[x.time,x])).values()].sort((a,b)=>a.time-b.time).filter(x=>[x.open,x.high,x.low,x.close,x.volume].every(Number.isFinite)&&x.open>0&&x.close>0&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)&&x.volume>=0);
}
export {signalAt,simulate,metrics,portfolio,variants,completedHourEnd};
async function main(){
 const data=new Map();for(const s of SYMBOLS){try{const b=await fetchBars(s);if(b.length>1000)data.set(s,b);console.log('loaded',s,b.length);}catch(e){console.warn('skip',s,e.message);}}
 if(data.size<2)throw Error('Insufficient symbol history');
 const perSymbol={},results=[];
 for(const v of variants){
  const all={training:[],validation:[],test:[]};
  for(const [s,b] of data){const a=Math.floor(b.length*.6),z=Math.floor(b.length*.8);const parts={training:simulate(b,v,220,a),validation:simulate(b,v,a,z),test:simulate(b,v,z,b.length-2)};for(const [k,ts] of Object.entries(parts)){ts.forEach(t=>t.symbol=s);all[k].push(...ts);}}
  const report={variant:v.id,training:metrics(all.training),validation:metrics(all.validation),test:metrics(all.test),portfolio:{training:portfolio(all.training),validation:portfolio(all.validation),test:portfolio(all.test)},perAsset:Object.fromEntries([...data].map(([s,b])=>{const cut1=Math.floor(b.length*.8);const ts=simulate(b,v,cut1,b.length-2);return [s,metrics(ts)];}))};
  results.push(report);
 }
 const stressed={};for(const v of variants){const all=[];for(const [s,b] of data){const ts=simulate(b,v,Math.floor(b.length*.8),b.length-2,Number(process.env.MV_STRESS_FEE_PER_SIDE??.0015),Number(process.env.MV_STRESS_SLIPPAGE_PER_SIDE??.0005));ts.forEach(t=>t.symbol=s);all.push(...ts);}stressed[v.id]={test:metrics(all),portfolioTest:portfolio(all)};}
 results.sort((a,b)=>b.validation.profitFactor-a.validation.profitFactor);
 const best=results[0];
 const output={generatedAt:new Date().toISOString(),symbols:[...data.keys()],interval:'1h',years:YEARS,costs:{feePerSidePct:FEE*100,slippagePerSidePct:SLIP*100,stressFeePerSidePct:Number(process.env.MV_STRESS_FEE_PER_SIDE??.0015)*100,stressSlippagePerSidePct:Number(process.env.MV_STRESS_SLIPPAGE_PER_SIDE??.0005)*100},methodology:'Hourly log-return reversal; entry at next hourly open; non-overlapping trades per asset; ATR stop/target; conservative stop-first when both touched; max holding 2 or 4 bars; 60/20/20 chronological split; portfolio risk 0.10% per trade, max 6 positions, max 0.9x gross; costs charged on both sides. 4h context variant uses a lagged four-hour return proxy. Research only; current universe has survivorship bias; no order-book spread/market impact or funding model.',results,stress:stressed,selection:{historicalCandidate:null,reason:'No candidate is approved by this benchmark alone. Require robust validation, multiple-testing correction and forward paper results.'},liveApproval:{approved:false,reason:'Historical simulation cannot authorize live trading.'}};
 await fs.mkdir('artifacts',{recursive:true});await fs.writeFile('artifacts/crypto-1h-reversal-benchmark.json',JSON.stringify(output,null,2));
 console.log(JSON.stringify({symbols:output.symbols,results:results.map(x=>({variant:x.variant,trainPF:x.training.profitFactor,valPF:x.validation.profitFactor,testPF:x.test.profitFactor,testTrades:x.test.trades,testNet:x.test.netUsd,testDD:x.test.maxDrawdownPct,portfolioTest:x.portfolio.test,stress:stressed[x.variant]}))},null,2));
}
if(import.meta.url===`file://${process.argv[1]}`)main().catch(e=>{console.error(e);process.exitCode=1;});
