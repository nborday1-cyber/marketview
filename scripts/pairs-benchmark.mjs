#!/usr/bin/env node
/**
 * Experimental daily crypto pairs benchmark.
 * Rolling Engle-Granger-style residual stationarity filter, rolling OLS hedge ratio,
 * z-score entries/exits, next-session open fills, two-leg costs and shared capital.
 * Research only: no exchange order-book, funding, borrow, delisting or impact model.
 */
import fs from 'node:fs/promises';

const BASES=['https://data-api.binance.vision','https://api.binance.com'];
const SYMBOLS=(process.env.MV_PAIR_SYMBOLS||'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,LINKUSDT,LTCUSDT').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean).slice(0,20);
const YEARS=Math.min(5,Math.max(1,Number(process.env.MV_PAIR_YEARS)||5));
const FEE=Number(process.env.MV_FEE_PER_SIDE??0.001);
const SLIPPAGE=Number(process.env.MV_SLIPPAGE_PER_SIDE??0.0002);
const START=10000;
const WINDOW=180;
const MAX_HOLD=30;
function completedDayEnd(now=Date.now()){const day=86400000;return Math.floor(now/day)*day-1;}

function fitSpread(logA,logB){
  if(logA.length!==logB.length||logA.length<30)return null;
  const n=logA.length, ma=logA.reduce((s,v)=>s+v,0)/n, mb=logB.reduce((s,v)=>s+v,0)/n;
  let cov=0,varB=0;
  for(let i=0;i<n;i++){cov+=(logA[i]-ma)*(logB[i]-mb);varB+=(logB[i]-mb)**2;}
  if(varB<=1e-12)return null;
  const beta=cov/varB,alpha=ma-beta*mb,residuals=logA.map((v,i)=>v-alpha-beta*logB[i]);
  const mean=residuals.reduce((s,v)=>s+v,0)/n;
  const variance=residuals.reduce((s,v)=>s+(v-mean)**2,0)/Math.max(1,n-2);
  return {alpha,beta,residuals,mean,sd:Math.sqrt(variance)};
}
function adfTstat(residuals){
  const n=residuals.length-1;
  if(n<20)return {tStat:Infinity,phi:0,halfLife:Infinity};
  const x=residuals.slice(0,-1), y=residuals.slice(1).map((v,i)=>v-x[i]);
  const mx=x.reduce((s,v)=>s+v,0)/n,my=y.reduce((s,v)=>s+v,0)/n;
  let cov=0,vx=0;
  for(let i=0;i<n;i++){cov+=(x[i]-mx)*(y[i]-my);vx+=(x[i]-mx)**2;}
  if(vx<=1e-12)return {tStat:Infinity,phi:0,halfLife:Infinity};
  const phi=cov/vx,intercept=my-phi*mx;
  let rss=0;
  for(let i=0;i<n;i++)rss+=(y[i]-intercept-phi*x[i])**2;
  const se=Math.sqrt((rss/Math.max(1,n-2))/vx);
  const halfLife=phi<0&&phi>-1?-Math.log(2)/Math.log(1+phi):Infinity;
  return {tStat:se>0?phi/se:Infinity,phi,halfLife};
}
function pairSignalAt(a,b,i,window=WINDOW){
  if(i<window||!a[i]||!b[i]||a[i].close<=0||b[i].close<=0)return null;
  const A=a.slice(i-window,i).map(x=>Math.log(x.close)),B=b.slice(i-window,i).map(x=>Math.log(x.close));
  const fit=fitSpread(A,B);
  if(!fit||fit.beta<=0||fit.sd<=1e-9)return null;
  const adf=adfTstat(fit.residuals);
  if(!(adf.tStat < -3.0)||adf.halfLife<2||adf.halfLife>30)return null;
  const z=(Math.log(a[i].close)-fit.alpha-fit.beta*Math.log(b[i].close)-fit.mean)/fit.sd;
  return {z,fit,adf};
}
function simulatePair(a,b,symbolA,symbolB,from,to,fee=FEE,slippage=SLIPPAGE){
  const trades=[];let i=Math.max(from,WINDOW),lastExit=i;
  const end=Math.min(to,a.length-2,b.length-2);
  while(i<end){
    if(i<=lastExit){i++;continue;}
    const signal=pairSignalAt(a,b,i);
    if(!signal||Math.abs(signal.z)<2){i++;continue;}
    const entryIndex=i+1,entryA=a[entryIndex].open,entryB=b[entryIndex].open;
    if(!(entryA>0&&entryB>0)){i++;continue;}
    const beta=signal.fit.beta,wA=1/(1+beta),wB=beta/(1+beta);
    const sideA=signal.z>0?-1:1,sideB=-sideA;
    let exitIndex=Math.min(i+MAX_HOLD+1,end),reason='time';
    for(let j=i+1;j<=Math.min(i+MAX_HOLD,end);j++){
      const z=(Math.log(a[j].close)-signal.fit.alpha-beta*Math.log(b[j].close)-signal.fit.mean)/signal.fit.sd;
      if(Math.abs(z)>=3.5){exitIndex=Math.min(j+1,end);reason='spread_stop';break;}
      if(Math.abs(z)<=0.5){exitIndex=Math.min(j+1,end);reason='mean_reverted';break;}
    }
    const exitA=exitIndex===end?a[exitIndex].close:a[exitIndex].open;
    const exitB=exitIndex===end?b[exitIndex].close:b[exitIndex].open;
    const gross=START*(wA*sideA*(exitA/entryA-1)+wB*sideB*(exitB/entryB-1));
    const costs=START*2*(fee+slippage);
    const pnl=gross-costs;
    const riskUsd=START*0.02;
    trades.push({symbol:symbolA+'/'+symbolB,strategy:'cointegration_pairs',side:signal.z>0?'SHORT_A_LONG_B':'LONG_A_SHORT_B',entryTime:a[entryIndex].time,exitTime:a[exitIndex].time,entryA,entryB,exitA,exitB,beta,entryZ:signal.z,adfTstat:signal.adf.tStat,halfLife:signal.adf.halfLife,reason,notionalUsd:START,riskUsd,pnl,returnOnEquityPct:pnl/START*100});
    lastExit=exitIndex;i=exitIndex+1;
  }
  return trades;
}
function metric(trades){
  let equity=START,peak=START,maxDD=0,wins=0,grossWin=0,grossLoss=0;
  for(const t of [...trades].sort((a,b)=>a.exitTime-b.exitTime)){
    equity+=t.pnl;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);
    if(t.pnl>0){wins++;grossWin+=t.pnl;}else grossLoss+=Math.abs(t.pnl);
  }
  return {trades:trades.length,winRate:trades.length?wins/trades.length*100:0,profitFactor:grossLoss?grossWin/grossLoss:grossWin?99:0,netUsd:equity-START,returnPct:(equity/START-1)*100,maxDrawdownPct:maxDD*100};
}
function portfolioMetric(trades,riskFraction=0.001,maxPositions=9,maxGross=0.9){
  const ordered=[...trades].sort((a,b)=>a.entryTime-b.entryTime||a.exitTime-b.exitTime);
  let equity=START,peak=START,maxDD=0,wins=0,grossWin=0,grossLoss=0,executed=0,skipped=0;
  const active=[];
  const settle=time=>{for(let i=active.length-1;i>=0;i--)if(active[i].exitTime<=time){const t=active.splice(i,1)[0];equity+=t.pnl;if(t.pnl>0){wins++;grossWin+=t.pnl;}else grossLoss+=Math.abs(t.pnl);executed++;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);}};
  for(const t of ordered){settle(t.entryTime);if(active.length>=maxPositions||equity<=0){skipped++;continue;}const risk=equity*riskFraction,scale=risk/t.riskUsd,notional=t.notionalUsd*scale,open=active.reduce((s,p)=>s+p.notionalUsd,0);if(open+notional>equity*maxGross){skipped++;continue;}active.push({exitTime:t.exitTime,pnl:t.pnl/t.riskUsd*risk,notionalUsd:notional});}
  settle(Infinity);
  return {trades:executed,skippedTrades:skipped,winRate:executed?wins/executed*100:0,profitFactor:grossLoss?grossWin/grossLoss:grossWin?99:0,netUsd:equity-START,returnPct:(equity/START-1)*100,realizedMaxDrawdownPct:maxDD*100,maxGrossExposure:maxGross+'x'};
}
async function fetchHistory(symbol){
  const end=completedDayEnd(),start=end-YEARS*365.25*86400000,rows=[];let cursor=start;
  while(cursor<end){
    const params=new URLSearchParams({symbol,interval:'1d',startTime:String(Math.floor(cursor)),endTime:String(end),limit:'1000'});let payload,last;
    for(const base of BASES){try{const res=await fetch(base+'/api/v3/klines?'+params,{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error(base+' HTTP '+res.status);payload=await res.json();break;}catch(e){last=e;}}
    if(!Array.isArray(payload))throw Error(last?.message||'Binance history unavailable');
    if(!payload.length)break;
    for(const k of payload)rows.push({time:+k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]});
    const next=+payload.at(-1)[0]+86400000;if(next<=cursor)break;cursor=next;await new Promise(r=>setTimeout(r,80));
  }
  return [...new Map(rows.map(x=>[x.time,x])).values()].sort((a,b)=>a.time-b.time);
}
export {fitSpread,adfTstat,pairSignalAt,simulatePair,metric,portfolioMetric,completedDayEnd};
async function main(){
  const data=new Map();
  for(const symbol of SYMBOLS){try{data.set(symbol,await fetchHistory(symbol));console.log('loaded',symbol,data.get(symbol).length);}catch(e){console.warn('skip',symbol,e.message);}}
  const symbols=[...data.keys()],pairs=[];
  if(symbols.length<3)throw Error('At least three complete symbols required for pair research.');
  const reference=data.get(symbols[0]),warm=Math.floor(reference.length*0.6),valEnd=Math.floor(reference.length*0.8);
  const combined={training:[],validation:[],untouchedTest:[]};
  for(let x=0;x<symbols.length;x++)for(let y=x+1;y<symbols.length;y++){
    const sa=symbols[x],sb=symbols[y],a=data.get(sa),b=data.get(sb);
    const mapB=new Map(b.map(v=>[v.time,v])),alignedA=[],alignedB=[];
    for(const bar of a){const other=mapB.get(bar.time);if(other){alignedA.push(bar);alignedB.push(other);}}
    if(alignedA.length<WINDOW+100)continue;
    const split60=Math.floor(alignedA.length*0.6),split80=Math.floor(alignedA.length*0.8);
    const parts={training:simulatePair(alignedA,alignedB,sa,sb,WINDOW,split60),validation:simulatePair(alignedA,alignedB,sa,sb,split60,split80),untouchedTest:simulatePair(alignedA,alignedB,sa,sb,split80,alignedA.length-2)};
    for(const [k,v] of Object.entries(parts))combined[k].push(...v);
    pairs.push({pair:sa+'/'+sb,candles:alignedA.length,training:metric(parts.training),validation:metric(parts.validation),untouchedTest:metric(parts.untouchedTest)});
  }
  const portfolio=Object.fromEntries(Object.entries(combined).map(([k,v])=>[k,portfolioMetric(v)]));
  const result={generatedAt:new Date().toISOString(),symbols,interval:'1d',years:YEARS,pairsTested:pairs.length,tradeCount:Object.values(combined).reduce((s,a)=>s+a.length,0),costs:{feePerSidePct:FEE*100,slippagePerSidePct:SLIPPAGE*100,twoLegRoundTripCostPct:2*(FEE+SLIPPAGE)*100},methodology:'Rolling 180-day OLS log-price hedge ratio and residual z-score; simplified zero-lag Engle-Granger ADF t-stat filter < -3.0; half-life 2-30 days; entry at |z|>=2; exit at |z|<=0.5, stop at |z|>=3.5, maximum 30 days; next-day open execution; equal gross-notional two-leg book beta-weighted. 60/20/20 chronological splits. Current-universe survivorship bias, stable daily fills, borrow/funding and market impact are not fully modelled. Portfolio drawdown is realized-only. Research only.',portfolio,pairs,liveApproval:{approved:false,reason:'Pairs research is not live-approved. Requires higher-cost stress, mark-to-market risk, universe/survivorship controls and forward paper validation.'},trades:Object.values(combined).flat().slice(0,50000)};
  await fs.mkdir('artifacts',{recursive:true});await fs.writeFile('artifacts/pairs-benchmark.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({pairsTested:result.pairsTested,tradeCount:result.tradeCount,costs:result.costs,portfolio},null,2));
}
if(import.meta.url===`file://${process.argv[1]}`)main().catch(e=>{console.error(e);process.exitCode=1;});
