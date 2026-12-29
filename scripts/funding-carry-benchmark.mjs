#!/usr/bin/env node
/**
 * Funding carry research: long spot + short same-notional perpetual.
 * Uses realized historical funding payments only after entry; signals use past payments.
 * Research only. No live execution, borrow, liquidation, exchange outages or impact model.
 */
import fs from 'node:fs/promises';
const SYMBOLS=(process.env.MV_CARRY_SYMBOLS||'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,LINKUSDT,LTCUSDT').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean).slice(0,20);
const YEARS=Math.min(5,Math.max(1,Number(process.env.MV_CARRY_YEARS)||5));
const FEE=Number(process.env.MV_FEE_PER_SIDE??0.001),SLIPPAGE=Number(process.env.MV_SLIPPAGE_PER_SIDE??0.0002),START=10000;
const BASES=['https://data-api.binance.vision','https://api.binance.com'];
const FUTURES='https://fapi.binance.com';
const MS8H=8*60*60*1000;

function carrySignal(rates,index,entryThreshold,exitThreshold){
  const window=rates.slice(Math.max(0,index-2),index+1).filter(Number.isFinite);
  if(window.length<3)return {enter:false,exit:false,average:null};
  const average=window.reduce((a,b)=>a+b,0)/window.length;
  return {enter:average>=entryThreshold,exit:average<exitThreshold,average};
}
function carryPnl(spotEntry,perpEntry,spotExit,perpExit,fundingSum,legNotional,fee=FEE,slippage=SLIPPAGE){
  const basisPnl=legNotional*((spotExit/spotEntry-1)-(perpExit/perpEntry-1));
  const fundingPnl=legNotional*fundingSum;
  const costs=legNotional*4*(fee+slippage); // two legs x open/close
  return {basisPnl,fundingPnl,costs,netPnl:basisPnl+fundingPnl-costs};
}
async function fetchPaged(urlBase,path,symbol,start,end){
  const rows=[];let cursor=start;
  while(cursor<end){
    const params=new URLSearchParams({symbol,startTime:String(Math.floor(cursor)),endTime:String(Math.floor(end)),limit:'1000'});
    if(path.includes('klines')){params.set('interval','8h');}
    let payload,last;
    const bases=urlBase==='spot'?BASES:[FUTURES];
    for(const base of bases){try{const res=await fetch(base+path+'?'+params,{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});if(!res.ok)throw Error(base+' HTTP '+res.status);payload=await res.json();break;}catch(e){last=e;}}
    if(!Array.isArray(payload))throw Error(last?.message||'Binance endpoint unavailable');
    if(!payload.length)break;
    rows.push(...payload);
    const lastTime=path.includes('fundingRate')?Number(payload.at(-1).fundingTime):Number(payload.at(-1)[0]);
    const next=lastTime+(path.includes('fundingRate')?1:MS8H);
    if(next<=cursor)break;cursor=next;
    await new Promise(r=>setTimeout(r,70));
  }
  return rows;
}
async function loadSymbol(symbol,start,end){
  const [spotRows,perpRows,fundingRows]=await Promise.all([
    fetchPaged('spot','/api/v3/klines',symbol,start,end),
    fetchPaged('futures','/fapi/v1/klines',symbol,start,end),
    fetchPaged('futures','/fapi/v1/fundingRate',symbol,start,end)
  ]);
  const bars=rows=>rows.map(k=>({time:+k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));
  const spot=bars(spotRows),perp=bars(perpRows),funding=fundingRows.map(x=>({time:+x.fundingTime,rate:+x.fundingRate})).filter(x=>Number.isFinite(x.rate)).sort((a,b)=>a.time-b.time);
  const pm=new Map(perp.map(x=>[x.time,x])),alignedSpot=[],alignedPerp=[];
  for(const s of spot){const p=pm.get(s.time);if(p&&s.close>0&&p.close>0){alignedSpot.push(s);alignedPerp.push(p);}}
  const fm=new Map(funding.map(x=>[x.time,x.rate]));
  return {spot:alignedSpot,perp:alignedPerp,funding:fm,fundingRows:funding};
}
function simulateCarry(data,symbol,from,to,entryThreshold,exitThreshold,maxHoldBars,fee=FEE,slippage=SLIPPAGE){
  const {spot,perp,funding}=data,trades=[];let i=Math.max(from,3),lastExit=i;
  const end=Math.min(to,spot.length-2,perp.length-2),legNotional=START/2;
  const rates=spot.map(bar=>funding.get(bar.time)??NaN);
  while(i<end){
    if(i<=lastExit){i++;continue;}
    const signal=carrySignal(rates,i,entryThreshold,exitThreshold);
    if(!signal.enter){i++;continue;}
    const entryIndex=i+1,entryTime=spot[entryIndex].time,entryS=spot[entryIndex].open,entryP=perp[entryIndex].open;
    if(!(entryS>0&&entryP>0)){i++;continue;}
    let exitIndex=Math.min(i+maxHoldBars+1,end),reason='max_hold';
    for(let j=entryIndex+1;j<=Math.min(i+maxHoldBars,end);j++){
      const check=carrySignal(rates,j,entryThreshold,exitThreshold);
      const basisMove=(spot[j].close/entryS-1)-(perp[j].close/entryP-1);
      if(basisMove<=-0.01){exitIndex=Math.min(j+1,end);reason='basis_stop';break;}
      if(check.exit){exitIndex=Math.min(j+1,end);reason='funding_faded';break;}
    }
    const exitS=exitIndex===end?spot[exitIndex].close:spot[exitIndex].open;
    const exitP=exitIndex===end?perp[exitIndex].close:perp[exitIndex].open;
    const exitTime=spot[exitIndex].time;
    const payments=[...funding.entries()].filter(([time])=>time>entryTime&&time<exitTime).map(([,rate])=>rate);
    const fundingSum=payments.reduce((a,b)=>a+b,0);
    const pnl=carryPnl(entryS,entryP,exitS,exitP,fundingSum,legNotional,fee,slippage);
    let worst=0,accrued=0;
    for(let j=entryIndex;j<=exitIndex;j++){
      const payment=j>entryIndex?funding.get(spot[j].time):undefined;if(Number.isFinite(payment))accrued+=payment;
      const mark=legNotional*((spot[j].close/entryS-1)-(perp[j].close/entryP-1)+accrued)-legNotional*2*(fee+slippage);
      worst=Math.min(worst,mark);
    }
    const riskUsd=legNotional*0.01+legNotional*4*(fee+slippage);
    trades.push({symbol,strategy:'spot_perp_funding_carry',side:'LONG_SPOT_SHORT_PERP',entryTime,exitTime,entrySpot:entryS,entryPerp:entryP,exitSpot:exitS,exitPerp:exitP,fundingPayments:payments.length,fundingSum,entryFundingAverage:signal.average,exitReason:reason,basisPnl:pnl.basisPnl,fundingPnl:pnl.fundingPnl,costs:pnl.costs,notionalUsd:START,riskUsd,pnl:pnl.netPnl,maxAdverseUsd:worst,returnOnEquityPct:pnl.netPnl/START*100});
    lastExit=exitIndex;i=exitIndex+1;
  }
  return trades;
}
function metric(trades){
  let equity=START,peak=START,maxDD=0,wins=0,grossWin=0,grossLoss=0;
  for(const t of [...trades].sort((a,b)=>a.exitTime-b.exitTime)){equity+=t.pnl;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);if(t.pnl>0){wins++;grossWin+=t.pnl;}else grossLoss+=Math.abs(t.pnl);}
  return {trades:trades.length,winRate:trades.length?wins/trades.length*100:0,profitFactor:grossLoss?grossWin/grossLoss:grossWin?99:0,netUsd:equity-START,returnPct:(equity/START-1)*100,maxDrawdownPct:maxDD*100};
}
function portfolioMetric(trades,riskFraction=0.001,maxPositions=4,maxGross=0.9){
  const ordered=[...trades].sort((a,b)=>a.entryTime-b.entryTime||a.exitTime-b.exitTime);
  let equity=START,peak=START,maxDD=0,wins=0,grossWin=0,grossLoss=0,executed=0,skipped=0;const active=[];
  const settle=time=>{for(let i=active.length-1;i>=0;i--)if(active[i].exitTime<=time){const t=active.splice(i,1)[0];equity+=t.pnl;if(t.pnl>0){wins++;grossWin+=t.pnl;}else grossLoss+=Math.abs(t.pnl);executed++;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);}};
  for(const t of ordered){settle(t.entryTime);if(active.length>=maxPositions||equity<=0){skipped++;continue;}const risk=equity*riskFraction,scale=risk/t.riskUsd,notional=t.notionalUsd*scale,open=active.reduce((s,p)=>s+p.notionalUsd,0);if(open+notional>equity*maxGross){skipped++;continue;}active.push({exitTime:t.exitTime,pnl:t.pnl/t.riskUsd*risk,notionalUsd:notional});}
  settle(Infinity);
  return {trades:executed,skippedTrades:skipped,winRate:executed?wins/executed*100:0,profitFactor:grossLoss?grossWin/grossLoss:grossWin?99:0,netUsd:equity-START,returnPct:(equity/START-1)*100,realizedMaxDrawdownPct:maxDD*100,maxGrossExposure:maxGross+'x'};
}
export {carrySignal,carryPnl,simulateCarry,metric,portfolioMetric};
async function main(){
  const start=Date.now()-YEARS*365.25*86400000,end=Date.now(),loaded=new Map();
  for(const symbol of SYMBOLS){try{loaded.set(symbol,await loadSymbol(symbol,start,end));console.log('loaded',symbol,loaded.get(symbol).spot.length,'bars',loaded.get(symbol).fundingRows.length,'funding payments');}catch(e){console.warn('skip',symbol,e.message);}}
  const variants=[
    {id:'carry_20bp',entry:0.0002,exit:0.00005,hold:21*3},
    {id:'carry_30bp',entry:0.0003,exit:0.00005,hold:30*3},
    {id:'carry_50bp',entry:0.0005,exit:0.0001,hold:30*3},
    {id:'carry_30bp_14d',entry:0.0003,exit:0.0001,hold:14*3},
    {id:'carry_40bp_7d',entry:0.0004,exit:0.0001,hold:7*3}
  ];
  const assetResults=[],allTrades=[];
  for(const [symbol,data] of loaded){
    const warm=Math.floor(data.spot.length*0.6),valEnd=Math.floor(data.spot.length*0.8);
    for(const v of variants){
      const parts={training:simulateCarry(data,symbol,3,warm,v.entry,v.exit,v.hold),validation:simulateCarry(data,symbol,warm,valEnd,v.entry,v.exit,v.hold),untouchedTest:simulateCarry(data,symbol,valEnd,data.spot.length-2,v.entry,v.exit,v.hold)};
      for(const [split,trades] of Object.entries(parts)){allTrades.push(...trades.map(t=>({...t,split,variant:v.id})));}
      assetResults.push({symbol,variant:v.id,training:metric(parts.training),validation:metric(parts.validation),untouchedTest:metric(parts.untouchedTest)});
    }
  }
  const portfolioResults=[];
  for(const v of variants)for(const split of ['training','validation','untouchedTest']){
    const trades=allTrades.filter(t=>t.variant===v.id&&t.split===split);
    portfolioResults.push({variant:v.id,split,isolated:metric(trades),portfolio:portfolioMetric(trades)});
  }
  const assessments=variants.map(v=>{
    const pick=split=>portfolioResults.find(x=>x.variant===v.id&&x.split===split)?.portfolio;
    const train=pick('training'),val=pick('validation'),test=pick('untouchedTest'),failures=[];
    if(!train||train.profitFactor<1)failures.push('training PF below 1.00');
    if(!val||val.profitFactor<1.10)failures.push('validation PF below 1.10');
    if(!test||test.trades<100)failures.push('fewer than 100 executed test trades');
    if(!test||test.profitFactor<1.10)failures.push('test PF below 1.10');
    if(!test||test.netUsd<=0)failures.push('test net P&L is not positive');
    if(!test||test.realizedMaxDrawdownPct>10)failures.push('test realized drawdown exceeds 10%');
    return {variant:v.id,status:failures.length?'not_qualified':'historical_candidate_only',failures,trainingPF:train?.profitFactor??null,validationPF:val?.profitFactor??null,testTrades:test?.trades??0,testPF:test?.profitFactor??null,testNetUsd:test?.netUsd??null,testDrawdownPct:test?.realizedMaxDrawdownPct??null};
  });
  const result={generatedAt:new Date().toISOString(),symbols:[...loaded.keys()],interval:'8h',years:YEARS,costs:{feePerSidePct:FEE*100,slippagePerSidePct:SLIPPAGE*100,roundTripSpotPerpCostPct:4*(FEE+SLIPPAGE)*100},methodology:'Long spot plus equal-notional short perpetual, no leverage above 1x per leg. Signals use trailing three already-paid funding observations at a bar close; entries at next 8h open. Exit after funding average falls below exit threshold or maximum hold; realized funding payments strictly between entry and exit are summed. PnL includes spot/perp basis change, funding and four fills (spot/perp open/close). 60/20/20 chronological splits. Current-universe survivorship, stable borrow-free spot long, liquidation/venue outage and market-impact assumptions remain limitations. Portfolio drawdown is realized-only; a pre-set 1% basis-loss stop determines ex-ante position risk; observed adverse excursion is reported for diagnostics.',assetResults,portfolioResults,assessments,liveApproval:{approved:false,reason:'Funding carry historical backtest is not live approval; requires forward paper, live funding reconciliation, basis mark-to-market, execution and venue operational validation.'},trades:allTrades.slice(0,50000)};
  await fs.mkdir('artifacts',{recursive:true});await fs.writeFile('artifacts/funding-carry-benchmark.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({symbols:result.symbols,variants:assessments,costs:result.costs},null,2));
}
if(import.meta.url===`file://${process.argv[1]}`)main().catch(e=>{console.error(e);process.exitCode=1;});
