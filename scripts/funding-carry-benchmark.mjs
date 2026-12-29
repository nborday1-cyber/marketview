#!/usr/bin/env node
/**
 * Funding carry research: long spot + short same-notional perpetual.
 * Uses realized historical funding payments only after entry; signals use past payments.
 * Research only. No live execution, borrow, liquidation, exchange outages or impact model.
 */
import fs from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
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
function unzipCsv(buffer){
  let eocd=-1;
  for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65558);i--){
    if(buffer.readUInt32LE(i)===0x06054b50){eocd=i;break;}
  }
  if(eocd<0)throw Error('ZIP end-of-central-directory not found');
  const entries=buffer.readUInt16LE(eocd+10),centralOffset=buffer.readUInt32LE(eocd+16);
  let offset=centralOffset;
  for(let n=0;n<entries;n++){
    if(buffer.readUInt32LE(offset)!==0x02014b50)throw Error('Invalid ZIP central directory');
    const method=buffer.readUInt16LE(offset+10),compressedSize=buffer.readUInt32LE(offset+20);
    const nameLen=buffer.readUInt16LE(offset+28),extraLen=buffer.readUInt16LE(offset+30),commentLen=buffer.readUInt16LE(offset+32);
    const localOffset=buffer.readUInt32LE(offset+42);
    if(buffer.readUInt32LE(localOffset)!==0x04034b50)throw Error('Invalid ZIP local file header');
    const localNameLen=buffer.readUInt16LE(localOffset+26),localExtraLen=buffer.readUInt16LE(localOffset+28);
    const dataStart=localOffset+30+localNameLen+localExtraLen;
    const compressed=buffer.subarray(dataStart,dataStart+compressedSize);
    const raw=method===0?compressed:method===8?inflateRawSync(compressed):null;
    if(!raw)throw Error('Unsupported ZIP compression method '+method);
    return raw.toString('utf8');
    offset+=46+nameLen+extraLen+commentLen;
  }
  throw Error('ZIP archive contains no files');
}
function normalizeTimestamp(value){
  const n=Number(value);return n>1e14?Math.floor(n/1000):n;
}
function parseKlineCsv(csv){
  return csv.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    const row=line.split(',');if(!/^\d+$/.test(row[0]||''))return null;
    return {time:normalizeTimestamp(row[0]),open:+row[1],high:+row[2],low:+row[3],close:+row[4],volume:+row[5]};
  }).filter(x=>x&&Number.isFinite(x.time)&&x.close>0);
}
function parseFundingCsv(csv){
  return csv.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    const row=line.split(',');if(!/^\d+$/.test(row[0]||''))return null;
    return {time:normalizeTimestamp(row[0]),intervalHours:Number(row[1]),rate:Number(row.at(-1))};
  }).filter(x=>x&&Number.isFinite(x.time)&&Number.isFinite(x.rate)).sort((a,b)=>a.time-b.time);
}
async function fetchArchiveCsv(url){
  const response=await fetch(url,{headers:{accept:'application/zip'},signal:AbortSignal.timeout(20000)});
  if(response.status===404)return '';
  if(!response.ok)throw Error(url+' HTTP '+response.status);
  return unzipCsv(Buffer.from(await response.arrayBuffer()));
}
function monthKeys(start,end){
  const out=[];let d=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1));
  const last=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),1));
  while(d<=last){out.push(d.toISOString().slice(0,7));d=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1));}
  return out;
}
async function loadSymbol(symbol,start,end){
  const spotRows=[],perpRows=[],fundingRows=[];
  const months=monthKeys(start,end);
  for(let offset=0;offset<months.length;offset+=4){
    const batch=months.slice(offset,offset+4);
    const results=await Promise.all(batch.map(async month=>{
      const spotUrl=`https://data.binance.vision/data/spot/monthly/klines/${symbol}/8h/${symbol}-8h-${month}.zip`;
      const perpUrl=`https://data.binance.vision/data/futures/um/monthly/klines/${symbol}/8h/${symbol}-8h-${month}.zip`;
      const fundingUrl=`https://data.binance.vision/data/futures/um/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${month}.zip`;
      return await Promise.all([fetchArchiveCsv(spotUrl),fetchArchiveCsv(perpUrl),fetchArchiveCsv(fundingUrl)]);
    }));
    for(const [spotCsv,perpCsv,fundingCsv] of results){
      if(spotCsv)spotRows.push(...parseKlineCsv(spotCsv));
      if(perpCsv)perpRows.push(...parseKlineCsv(perpCsv));
      if(fundingCsv)fundingRows.push(...parseFundingCsv(fundingCsv));
    }
    await new Promise(r=>setTimeout(r,40));
  }
  const perpMap=new Map(perpRows.map(x=>[x.time,x])),spot=[],perp=[];
  for(const s of spotRows){const p=perpMap.get(s.time);if(p&&s.time>=start.getTime()&&s.time<end.getTime()){spot.push(s);perp.push(p);}}
  const usableFunding=fundingRows.filter(x=>x.time>=start.getTime()&&x.time<end.getTime()).sort((a,b)=>a.time-b.time);
  const funding=new Map();let cursor=0,lastRate=NaN;
  for(const bar of spot){
    const closeTime=bar.time+MS8H;
    while(cursor<usableFunding.length&&usableFunding[cursor].time<closeTime){lastRate=usableFunding[cursor].rate;cursor++;}
    if(Number.isFinite(lastRate))funding.set(bar.time,lastRate);
  }
  if(!spot.length||!funding.size)throw Error('No aligned spot/perpetual candles or funding history in Binance Vision archive');
  return {spot,perp,funding,fundingRows:usableFunding};
}
function simulateCarry(data,symbol,from,to,entryThreshold,exitThreshold,maxHoldBars,fee=FEE,slippage=SLIPPAGE){
  const {spot,perp,funding,fundingRows}=data,trades=[];let i=Math.max(from,3),lastExit=i;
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
    const payments=fundingRows.filter(row=>row.time>entryTime&&row.time<exitTime).map(row=>row.rate);
    const fundingSum=payments.reduce((a,b)=>a+b,0);
    const pnl=carryPnl(entryS,entryP,exitS,exitP,fundingSum,legNotional,fee,slippage);
    let worst=0,accrued=0,fundingCursor=fundingRows.findIndex(row=>row.time>entryTime);
    if(fundingCursor<0)fundingCursor=fundingRows.length;
    for(let j=entryIndex;j<=exitIndex;j++){
      const markTime=spot[j].time+MS8H;
      while(fundingCursor<fundingRows.length&&fundingRows[fundingCursor].time<markTime){
        if(fundingRows[fundingCursor].time>entryTime)accrued+=fundingRows[fundingCursor].rate;
        fundingCursor++;
      }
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
export {carrySignal,carryPnl,simulateCarry,metric,portfolioMetric,parseKlineCsv,parseFundingCsv,normalizeTimestamp,unzipCsv};
async function main(){
  const end=new Date();end.setUTCDate(1);end.setUTCHours(0,0,0,0);
  const start=new Date(end.getTime()-YEARS*365.25*86400000),loaded=new Map();
  for(const symbol of SYMBOLS){try{loaded.set(symbol,await loadSymbol(symbol,start,end));console.log('loaded',symbol,loaded.get(symbol).spot.length,'bars',loaded.get(symbol).fundingRows.length,'funding payments');}catch(e){console.warn('skip',symbol,e.message);}}
  const variants=[
    {id:'carry_0p5bp_90d',entry:0.00005,exit:0.00001,hold:90*3},
    {id:'carry_0p8bp_90d',entry:0.00008,exit:0.00001,hold:90*3},
    {id:'carry_1bp_60d',entry:0.00010,exit:0.00002,hold:60*3},
    {id:'carry_1p5bp_60d',entry:0.00015,exit:0.00003,hold:60*3},
    {id:'carry_2bp',entry:0.0002,exit:0.00005,hold:30*3},
    {id:'carry_3bp',entry:0.0003,exit:0.00005,hold:30*3}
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
    if(!test||test.trades<30)failures.push('fewer than 30 executed test trades');
    if(!test||test.profitFactor<1.10)failures.push('test PF below 1.10');
    if(!test||test.netUsd<=0)failures.push('test net P&L is not positive');
    if(!test||test.realizedMaxDrawdownPct>10)failures.push('test realized drawdown exceeds 10%');
    return {variant:v.id,status:failures.length?'not_qualified':'historical_candidate_only',failures,trainingPF:train?.profitFactor??null,validationPF:val?.profitFactor??null,testTrades:test?.trades??0,testPF:test?.profitFactor??null,testNetUsd:test?.netUsd??null,testDrawdownPct:test?.realizedMaxDrawdownPct??null};
  });
  if(!loaded.size)throw Error('No symbols loaded from Binance Vision public archive; refusing to publish an empty benchmark.');
  const result={generatedAt:new Date().toISOString(),symbols:[...loaded.keys()],interval:'8h',years:YEARS,costs:{feePerSidePct:FEE*100,slippagePerSidePct:SLIPPAGE*100,roundTripSpotPerpCostPct:4*(FEE+SLIPPAGE)*100},methodology:'Long spot plus equal-notional short perpetual, no leverage above 1x per leg. Signals use trailing three already-paid funding observations at a bar close; entries at next 8h open. Exit after funding average falls below exit threshold or maximum hold; realized funding payments strictly between entry and exit are summed. PnL includes spot/perp basis change, funding and four fills (spot/perp open/close). 60/20/20 chronological splits. Current-universe survivorship, stable borrow-free spot long, liquidation/venue outage and market-impact assumptions remain limitations. Portfolio drawdown is realized-only; a pre-set 1% basis-loss stop determines ex-ante position risk; observed adverse excursion is reported for diagnostics.',assetResults,portfolioResults,assessments,forwardPaperRequirement:{minimumDays:60,minimumClosedTrades:100,minimumProfitFactor:1.15,maximumDrawdownPct:10,requirePositiveNetPnl:true,requireZeroRiskControlBreaches:true},liveApproval:{approved:false,reason:'Funding carry historical backtest is not live approval; requires forward paper, live funding reconciliation, basis mark-to-market, execution and venue operational validation.'},trades:allTrades.slice(0,50000)};
  await fs.mkdir('artifacts',{recursive:true});await fs.writeFile('artifacts/funding-carry-benchmark.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({symbols:result.symbols,variants:assessments,costs:result.costs},null,2));
}
if(import.meta.url===`file://${process.argv[1]}`)main().catch(e=>{console.error(e);process.exitCode=1;});
