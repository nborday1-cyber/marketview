#!/usr/bin/env node
/**
 * Cross-sectional crypto momentum/reversal research.
 * At each rebalance, long the top 3 and short the bottom 3 coins in a fixed 9-coin universe.
 * Positions are equal-notional, market-neutral, 0.9x total gross, held 7 or 14 days.
 * Research only: current-universe survivorship, borrow/funding and market impact are limitations.
 */
import fs from 'node:fs/promises';
const BASES=['https://data-api.binance.vision','https://api.binance.com'];
const SYMBOLS=(process.env.MV_XS_SYMBOLS||'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,LINKUSDT,LTCUSDT').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean).slice(0,20);
const YEARS=Math.min(5,Math.max(1,Number(process.env.MV_XS_YEARS)||5));
const FEE=Number(process.env.MV_FEE_PER_SIDE??0.001),SLIPPAGE=Number(process.env.MV_SLIPPAGE_PER_SIDE??0.0002),START=10000,GROSS=0.9,TOP_N=3;
function completedDayEnd(now=Date.now()){const day=86400000;return Math.floor(now/day)*day-1;}
function volatility(bars,index,lookback){
  const returns=[];for(let i=index-lookback+1;i<=index;i++){const prev=bars[i-1]?.close,now=bars[i]?.close;if(prev>0&&now>0)returns.push(Math.log(now/prev));}
  if(returns.length<Math.max(3,lookback*0.8))return null;
  const mean=returns.reduce((a,b)=>a+b,0)/returns.length;
  return Math.sqrt(returns.reduce((s,v)=>s+(v-mean)**2,0)/Math.max(1,returns.length-1));
}
function crossSectionalScores(barsBySymbol,symbols,index,variant){
  const scores=[];
  for(const symbol of symbols){
    const bars=barsBySymbol.get(symbol),lookback=variant.lookback;
    if(!bars||index<lookback||!bars[index]||!(bars[index-lookback].close>0))continue;
    const momentum=bars[index].close/bars[index-lookback].close-1;
    let score=momentum;
    if(variant.mode==='reversal')score=-momentum;
    if(variant.mode==='risk_adjusted'){
      const vol=volatility(bars,index,lookback);if(!(vol>0))continue;score=momentum/vol;
    }
    scores.push({symbol,score,momentum});
  }
  return scores.sort((a,b)=>a.score-b.score);
}
function selectLongShort(scores,topN=TOP_N){
  if(scores.length<topN*2)return null;
  return {shorts:scores.slice(0,topN).map(x=>x.symbol),longs:scores.slice(-topN).reverse().map(x=>x.symbol)};
}
function calculateBasketPnl(positions,barsBySymbol,entryIndex,exitIndex,equity,fee=FEE,slippage=SLIPPAGE){
  const legNotional=equity*GROSS/positions.length;let grossPnl=0;
  for(const position of positions){
    const bars=barsBySymbol.get(position.symbol),entry=bars?.[entryIndex]?.open,exit=bars?.[exitIndex]?.open;
    if(!(entry>0&&exit>0))return null;
    grossPnl+=legNotional*position.side*(exit/entry-1);
  }
  const costs=equity*GROSS*2*(fee+slippage);
  return {grossPnl,costs,netPnl:grossPnl-costs,legNotional,notionalUsd:equity*GROSS};
}
function simulateSplit(barsBySymbol,symbols,from,to,variant,fee=FEE,slippage=SLIPPAGE){
  let equity=START,peak=START,maxDrawdown=0,grossWin=0,grossLoss=0,wins=0,baskets=0,legs=0,skipped=0;
  const trades=[],hold=variant.hold,entryStart=Math.max(from,variant.lookback);
  for(let i=entryStart;i+hold+1<to;i+=hold){
    const scores=crossSectionalScores(barsBySymbol,symbols,i,variant),selection=selectLongShort(scores,TOP_N);
    if(!selection){skipped++;continue;}
    const positions=[...selection.longs.map(symbol=>({symbol,side:1})),...selection.shorts.map(symbol=>({symbol,side:-1}))];
    const entryIndex=i+1,exitIndex=i+hold+1;
    const pnl=calculateBasketPnl(positions,barsBySymbol,entryIndex,exitIndex,equity,fee,slippage);
    if(!pnl){skipped++;continue;}
    const entryCost=equity*GROSS*(fee+slippage);
    let adverse=0;
    for(let j=entryIndex;j<exitIndex;j++){
      let mark=0;
      for(const position of positions){
        const bars=barsBySymbol.get(position.symbol),entry=bars[entryIndex].open,close=bars[j].close;
        mark+=pnl.legNotional*position.side*(close/entry-1);
      }
      const markEquity=equity+mark-entryCost;
      peak=Math.max(peak,equity);
      adverse=Math.max(adverse,(peak-markEquity)/peak);
    }
    equity+=pnl.netPnl;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,adverse,(peak-equity)/peak);
    if(pnl.netPnl>0){wins++;grossWin+=pnl.netPnl;}else grossLoss+=Math.abs(pnl.netPnl);
    baskets++;legs+=positions.length;
    trades.push({entryTime:barsBySymbol.get(symbols[0])[entryIndex].time,exitTime:barsBySymbol.get(symbols[0])[exitIndex].time,entryIndex,exitIndex,longs:selection.longs,shorts:selection.shorts,grossPnl:pnl.grossPnl,costs:pnl.costs,netPnl:pnl.netPnl,equityAfter:equity});
  }
  return {baskets,legs,skippedBaskets:skipped,winRate:baskets?wins/baskets*100:0,profitFactor:grossLoss?grossWin/grossLoss:grossWin?99:0,netUsd:equity-START,returnPct:(equity/START-1)*100,maxDrawdownPct:maxDrawdown*100,endingEquity:equity,maxGrossExposure:GROSS+'x',trades};
}
async function fetchHistory(symbol){
  const end=completedDayEnd(),start=end-YEARS*365.25*86400000,rows=[];let cursor=start;
  while(cursor<end){
    const params=new URLSearchParams({symbol,interval:'1d',startTime:String(Math.floor(cursor)),endTime:String(end),limit:'1000'});let payload,last;
    for(const base of BASES){try{const res=await fetch(base+'/api/v3/klines?'+params,{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error(base+' HTTP '+res.status);payload=await res.json();break;}catch(e){last=e;}}
    if(!Array.isArray(payload))throw Error(last?.message||'Binance daily history unavailable');
    if(!payload.length)break;
    for(const k of payload)rows.push({time:+k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]});
    const next=+payload.at(-1)[0]+86400000;if(next<=cursor)break;cursor=next;await new Promise(r=>setTimeout(r,60));
  }
  return [...new Map(rows.map(x=>[x.time,x])).values()].sort((a,b)=>a.time-b.time);
}
export {volatility,crossSectionalScores,selectLongShort,calculateBasketPnl,simulateSplit,completedDayEnd};
async function main(){
  const raw=new Map();
  for(const symbol of SYMBOLS){try{raw.set(symbol,await fetchHistory(symbol));console.log('loaded',symbol,raw.get(symbol).length);}catch(e){console.warn('skip',symbol,e.message);}}
  const symbols=[...raw.keys()];if(symbols.length<6)throw Error('At least six aligned symbols required for cross-sectional ranking.');
  const first=raw.get(symbols[0]),maps=new Map(symbols.map(s=>[s,new Map(raw.get(s).map(b=>[b.time,b]))]));
  const times=first.map(b=>b.time).filter(t=>symbols.every(s=>maps.get(s).has(t)));
  const barsBySymbol=new Map(symbols.map(s=>[s,times.map(t=>maps.get(s).get(t))]));
  if(times.length<400)throw Error('Insufficient aligned daily history.');
  const warm=Math.floor(times.length*0.6),validationEnd=Math.floor(times.length*0.8);
  const variants=[
    {id:'xsmom_30d_7d',lookback:30,hold:7,mode:'momentum'},
    {id:'xsmom_90d_7d',lookback:90,hold:7,mode:'momentum'},
    {id:'xsmom_30d_14d',lookback:30,hold:14,mode:'momentum'},
    {id:'xsrev_7d_7d',lookback:7,hold:7,mode:'reversal'},
    {id:'xsrev_30d_7d',lookback:30,hold:7,mode:'reversal'},
    {id:'riskadj_mom_30d_7d',lookback:30,hold:7,mode:'risk_adjusted'}
  ];
  const results=variants.map(v=>{
    const training=simulateSplit(barsBySymbol,symbols,Math.max(v.lookback,1),warm,v),validation=simulateSplit(barsBySymbol,symbols,warm,validationEnd,v),test=simulateSplit(barsBySymbol,symbols,validationEnd,times.length-1,v);
    const failures=[];
    if(training.profitFactor<1)failures.push('training PF below 1.00');
    if(validation.profitFactor<1.10)failures.push('validation PF below 1.10');
    if(test.baskets<30)failures.push('fewer than 30 test baskets');
    if(test.profitFactor<1.10)failures.push('test PF below 1.10');
    if(test.netUsd<=0)failures.push('test net P&L is not positive');
    if(test.maxDrawdownPct>10)failures.push('test mark-to-market drawdown above 10%');
    return {variant:v.id,parameters:v, status:failures.length?'not_qualified':'historical_candidate_only',failures,training:{...training,trades:undefined},validation:{...validation,trades:undefined},untouchedTest:{...test,trades:undefined},testBaskets:test.baskets,testLegs:test.legs};
  });
  const result={generatedAt:new Date().toISOString(),symbols,interval:'1d',years:YEARS,alignedDays:times.length,costs:{feePerSidePct:FEE*100,slippagePerSidePct:SLIPPAGE*100,roundTripGrossBookCostPct:2*(FEE+SLIPPAGE)*100},methodology:'At each close, rank the fixed current nine-coin universe using past-only returns or volatility-adjusted returns. Long the top three and short the bottom three with equal leg notionals, 0.9x total gross exposure, next-day open entries, and exit at the open after 7 or 14 days. Rebalance without overlapping baskets. Costs include both entry and exit for all six legs. Drawdown includes daily close-to-close mark-to-market during each basket. 60/20/20 chronological splits. Current-universe survivorship bias, short borrow/funding and market impact are not fully modelled.',results,liveApproval:{approved:false,reason:'Cross-sectional backtest is not live approval; requires broader point-in-time universe, borrow/funding, executable spread and forward paper validation.'},testBasketsTotal:results.reduce((sum,x)=>sum+x.testBaskets,0)};
  await fs.mkdir('artifacts',{recursive:true});await fs.writeFile('artifacts/cross-sectional-benchmark.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({symbols,alignedDays:times.length,results:results.map(x=>({variant:x.variant,status:x.status,failures:x.failures,trainPF:x.training.profitFactor,valPF:x.validation.profitFactor,testPF:x.untouchedTest.profitFactor,testNet:x.untouchedTest.netUsd,testDD:x.untouchedTest.maxDrawdownPct,baskets:x.testBaskets}))},null,2));
}
if(import.meta.url===`file://${process.argv[1]}`)main().catch(e=>{console.error(e);process.exitCode=1;});
