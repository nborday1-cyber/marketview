import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, rsi, metric, simulate, portfolioMetric, indicators, signalAt, walkForwardWindows, intervalMilliseconds, completedCandleEnd, strategyTargetR, baseStrategyId } from '../scripts/historical-benchmark.mjs';
import { fitSpread, adfTstat, pairSignalAt, completedDayEnd as pairsCompletedDayEnd } from '../scripts/pairs-benchmark.mjs';
import { carrySignal, carryPnl, parseKlineCsv, parseFundingCsv, unzipCsv } from '../scripts/funding-carry-benchmark.mjs';
import { crossSectionalScores, selectLongShort, calculateBasketPnl, completedDayEnd as crossSectionalCompletedDayEnd } from '../scripts/cross-sectional-benchmark.mjs';
import { deflateRawSync } from 'node:zlib';

test('daily research datasets exclude the currently forming daily candle',()=>{
  const now=Date.UTC(2027,0,2,12,34,56),expected=Date.UTC(2027,0,2)-1;
  assert.equal(pairsCompletedDayEnd(now),expected);
  assert.equal(crossSectionalCompletedDayEnd(now),expected);
});

test('high-win target variants map to explicit reward multiples',()=>{
  assert.equal(strategyTargetR('keltner_reentry__tp35'),0.35);
  assert.equal(strategyTargetR('rsi_pullback__tp80'),0.8);
  assert.equal(strategyTargetR('keltner_reentry'),1);
  assert.equal(baseStrategyId('rsi_pullback__tp50'),'rsi_pullback');
});

test('benchmark data ends at the last fully completed candle',()=>{
  const now=Date.UTC(2027,0,2,12,34,56);
  assert.equal(completedCandleEnd(now,'4h'),Date.UTC(2027,0,2,12)-1);
  assert.equal(completedCandleEnd(now,'1d'),Date.UTC(2027,0,2)-1);
  assert.equal(intervalMilliseconds('4h'),14400000);
});

test('EMA returns a stable series after warmup', () => {
  const x = ema(Array.from({length:30},(_,i)=>i+1), 10);
  assert.equal(x.length,30);
  assert.ok(Number.isFinite(x.at(-1)));
});
test('RSI stays in the 0..100 range', () => {
  const x = rsi(Array.from({length:50},(_,i)=>100+i));
  assert.ok(x.slice(14).every(v => v >= 0 && v <= 100));
});
test('metrics handle empty samples without NaN', () => {
  const m = metric([]);
  assert.equal(m.trades,0);
  assert.equal(m.profitFactor,0);
  assert.equal(Number.isFinite(m.maxDrawdownPct),true);
});
test('simulator never uses future data for entry price', () => {
  const bars = Array.from({length:400},(_,i)=>{
    const close = 100 + i * 0.15 + Math.sin(i/4)*2;
    return {time:i*3600000,open:close-0.1,high:close+1,low:close-1,close,volume:1000+(i%11)*50};
  });
  const trades = simulate(bars,'trend',220,398);
  for (const t of trades) {
    assert.ok(t.entryTime > 220*3600000);
    assert.ok(t.exitTime >= t.entryTime);
    assert.ok(Number.isFinite(t.pnl));
  }
});

test('EMA trend strategy identifies a sustained upward regime', async () => {
  const { indicators, signalAt } = await import('../scripts/historical-benchmark.mjs');
  const bars = Array.from({length:400},(_,i)=>{
    const close = 100 + i * 0.5;
    return {time:i*14400000,open:close-0.1,high:close+1,low:close-1,close,volume:1000};
  });
  const x = indicators(bars);
  assert.equal(signalAt(bars,x,300,'ema_trend'),1);
  assert.equal(signalAt(bars,x,300,'trend_ensemble'),1);
  assert.equal(signalAt(bars,x,300,'ts_mom_30d_adx25'),1);
});

test('portfolio simulator caps concurrent positions and scales risk', () => {
  const trades = Array.from({length:5},(_,i)=>({
    entryTime:1, exitTime:2, riskUsd:100, notionalUsd:1000, pnl:200
  }));
  const result = portfolioMetric(trades,10000,0.0025,4);
  assert.equal(result.trades,4);
  assert.equal(result.skippedTrades,1);
  assert.equal(result.netUsd,200);
  assert.equal(result.maxConcurrentPositions,4);
});

test('portfolio gross exposure cap is enforced in diversified mode', () => {
  const trades = Array.from({length:5},(_,i)=>({
    entryTime:1, exitTime:2, riskUsd:100, notionalUsd:20000, pnl:200
  }));
  const result = portfolioMetric(trades,10000,0.001,9,0.9);
  assert.equal(result.trades,4);
  assert.equal(result.skippedTrades,1);
  assert.equal(result.maxGrossExposure,'0.9x');
});

test('liquidity sweep reversal detects a lower-wick reclaim', () => {
  const bars = Array.from({length:400},(_,i)=>{
    const close = 100 + Math.sin(i/8)*0.4;
    return {time:i*14400000,open:close,high:close+0.5,low:close-0.5,close,volume:1000};
  });
  const i=350, priorLow=Math.min(...bars.slice(i-20,i).map(b=>b.low));
  bars[i]={time:i*14400000,open:priorLow+0.1,high:priorLow+0.3,low:priorLow-1,close:priorLow+0.2,volume:3000};
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,i,'liquidity_sweep_reversal'),1);
});

test('failed breakout reversal detects a rejection beyond the prior channel', () => {
  const bars = Array.from({length:400},(_,i)=>{
    const close = 100 + Math.sin(i/8)*0.4;
    return {time:i*14400000,open:close,high:close+0.5,low:close-0.5,close,volume:1000};
  });
  const i=350, priorHigh=Math.max(...bars.slice(i-20,i).map(b=>b.high));
  bars[i]={time:i*14400000,open:priorHigh+0.2,high:priorHigh+1.5,low:priorHigh-0.1,close:priorHigh-0.5,volume:3000};
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,i,'failed_breakout_reversal'),-1);
});

test('CTREND-inspired multi-horizon price and volume factor detects aligned trend', () => {
  const bars = Array.from({length:700},(_,i)=>{
    const close = 50 + i * 0.25;
    return {time:i*14400000,open:close-0.05,high:close+0.5,low:close-0.5,close,volume:1200};
  });
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,650,'ctrend_factor'),1);
});

test('behavioral anchored-low reversal waits for drawdown and reclaim', () => {
  const bars = Array.from({length:700},(_,i)=>{
    const close = 200 - i * 0.2;
    return {time:i*14400000,open:close-0.1,high:close+0.4,low:close-0.5,close,volume:1000};
  });
  const i=650;
  const priorHigh=Math.max(...bars.slice(i-10,i).map(b=>b.high));
  const anchor=Math.min(...bars.slice(i-540,i).map(b=>b.low));
  const close=Math.max(priorHigh+1,anchor+5);
  bars[i]={time:i*14400000,open:close-1,high:close+1,low:close-1.5,close,volume:1500};
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,i,'anchor_low_reversal'),1);
});

test('pair regression recovers a known hedge ratio', () => {
  const b=Array.from({length:100},(_,i)=>Math.log(50+i*0.2));
  const a=b.map(v=>1.2+1.4*v);
  const fit=fitSpread(a,b);
  assert.ok(Math.abs(fit.beta-1.4)<1e-8);
  assert.ok(Math.abs(fit.alpha-1.2)<1e-8);
});

test('pair residual ADF proxy detects a stationary AR process', () => {
  let value=0;const residuals=[];
  for(let i=0;i<300;i++){value=0.5*value+Math.sin(i*12.9898)*0.1+Math.cos(i*78.233)*0.07;residuals.push(value);}
  const result=adfTstat(residuals);
  assert.ok(result.tStat < -3);
  assert.ok(result.halfLife >= 2 && result.halfLife <= 30);
});

test('pair signal refuses insufficient history', () => {
  const bars=Array.from({length:100},(_,i)=>({time:i,open:100,high:101,low:99,close:100,volume:1000}));
  assert.equal(pairSignalAt(bars,bars,50),null);
});

test('parameterized range expansion detects a high-volume wide candle', () => {
  const bars = Array.from({length:400},(_,i)=>({
    time:i*14400000,open:100,high:100.5,low:99.5,close:100,volume:1000
  }));
  const i=350;
  bars[i]={time:i*14400000,open:100,high:105,low:99.8,close:104.9,volume:2200};
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,i,'range_expansion_15x_v12'),1);
});

test('funding carry signal uses only the trailing three observed payments', () => {
  const rates=[0.0001,0.0002,0.0004,0.0001];
  const signal=carrySignal(rates,2,0.0002,0.00005);
  assert.equal(signal.enter,true);
  assert.ok(Math.abs(signal.average-0.00023333333333333333)<1e-12);
  assert.equal(carrySignal([0.0001,0.0002],1,0.0001,0.00005).enter,false);
});

test('spot-perpetual carry PnL includes basis, funding and four fills', () => {
  const result=carryPnl(100,101,102,102.5,0.01,5000,0.001,0.0002);
  assert.ok(Math.abs(result.basisPnl-25.742574257425765)<1e-8);
  assert.equal(result.fundingPnl,50);
  assert.ok(Math.abs(result.costs-24)<1e-10);
  assert.ok(Math.abs(result.netPnl-51.742574257425765)<1e-8);
});

test('walk-forward windows are sequential and do not overlap', () => {
  const windows=walkForwardWindows(1000,0.6,4);
  assert.equal(windows.length,4);
  assert.equal(windows[0].from,600);
  assert.equal(windows[0].to,windows[1].from);
  assert.equal(windows[3].to,998);
});

test('Binance Vision kline parser normalizes microsecond timestamps', () => {
  const bars=parseKlineCsv('open_time,open,high,low,close,volume\n1735689600000000,100,102,99,101,500');
  assert.equal(bars.length,1);
  assert.equal(bars[0].time,1735689600000);
  assert.equal(bars[0].close,101);
});

test('Binance Vision funding parser reads settled funding rate', () => {
  const rows=parseFundingCsv('calc_time,funding_interval_hours,last_funding_rate\n1735689600000,8,0.0001');
  assert.equal(rows.length,1);
  assert.equal(rows[0].time,1735689600000);
  assert.equal(rows[0].rate,0.0001);
  assert.equal(rows[0].intervalHours,8);
});

test('Binance Vision ZIP parser extracts the CSV payload', () => {
  const name=Buffer.from('sample.csv'),csv=Buffer.from('time,value\n1,ok\n'),compressed=deflateRawSync(csv);
  const local=Buffer.alloc(30+name.length+compressed.length);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
  local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(csv.length,22);
  local.writeUInt16LE(name.length,26);name.copy(local,30);compressed.copy(local,30+name.length);
  const central=Buffer.alloc(46+name.length);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);
  central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(csv.length,24);central.writeUInt16LE(name.length,28);
  name.copy(central,46);
  const eocd=Buffer.alloc(22);eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);
  eocd.writeUInt32LE(central.length,12);eocd.writeUInt32LE(local.length,16);
  assert.equal(unzipCsv(Buffer.concat([local,central,eocd])),csv.toString());
});

test('intermediate ADX27 momentum variant detects a confirmed strong trend', () => {
  const bars=Array.from({length:700},(_,i)=>{
    const close=50+i*0.25;
    return {time:i*14400000,open:close-0.05,high:close+0.5,low:close-0.5,close,volume:1200};
  });
  const x=indicators(bars);
  assert.equal(signalAt(bars,x,650,'ts_mom_30d_adx27'),1);
});

test('cross-sectional ranking selects strongest and weakest assets without lookahead', () => {
  const symbols=['A','B','C','D','E','F'];
  const barsBySymbol=new Map(symbols.map((symbol,i)=>[symbol,[
    {time:0,open:100,high:101,low:99,close:100,volume:1000},
    {time:1,open:100,high:101+i,low:99,close:101+i,volume:1000}
  ]]));
  const scores=crossSectionalScores(barsBySymbol,symbols,1,{lookback:1,mode:'momentum'});
  const selected=selectLongShort(scores,3);
  assert.deepEqual(selected.longs,['F','E','D']);
  assert.deepEqual(selected.shorts,['A','B','C']);
});

test('cross-sectional basket PnL includes six legs and round-trip execution costs', () => {
  const symbols=['A','B','C','D','E','F'];
  const barsBySymbol=new Map(symbols.map((symbol,i)=>[symbol,[
    {time:0,open:100,high:101,low:99,close:100,volume:1000},
    {time:1,open:100,high:101,low:99,close:100,volume:1000},
    {time:2,open:i<3?101:99,high:102,low:98,close:i<3?101:99,volume:1000}
  ]]));
  const positions=[...symbols.slice(0,3).map(symbol=>({symbol,side:1})),...symbols.slice(3).map(symbol=>({symbol,side:-1}))];
  const result=calculateBasketPnl(positions,barsBySymbol,1,2,10000,0.001,0.0002);
  assert.ok(Math.abs(result.grossPnl-90)<1e-8);
  assert.ok(Math.abs(result.costs-21.6)<1e-8);
  assert.ok(Math.abs(result.netPnl-68.4)<1e-8);
});


test('ADX-gated range expansion requires a strong trend regime', () => {
  const bars = Array.from({length:400},(_,i)=>{
    const close = 80 + i * 0.35;
    return {time:i*14400000,open:close-0.1,high:close+0.5,low:close-0.5,close,volume:1000};
  });
  const i=350, prior=bars[i-1].close;
  bars[i]={time:i*14400000,open:prior,high:prior+4,low:prior-0.2,close:prior+3.8,volume:2200};
  const x=indicators(bars);
  assert.ok(x.adx[i] >= 20);
  assert.equal(signalAt(bars,x,i,'range_expansion_adx20'),1);
});


test('high-volume Donchian breakout requires strong aligned trend', () => {
  const bars=Array.from({length:700},(_,i)=>{
    const close=50+i*0.25;
    return {time:i*14400000,open:close-0.05,high:close+0.5,low:close-0.5,close,volume:1200};
  });
  const i=650, priorHigh=Math.max(...bars.slice(i-55,i).map(z=>z.high));
  bars[i]={time:i*14400000,open:priorHigh+0.1,high:priorHigh+2,low:priorHigh,close:priorHigh+1.8,volume:2400};
  const x=indicators(bars);
  assert.ok(x.adx[i]>=30);
  assert.equal(signalAt(bars,x,i,'donchian_adx30_vol'),1);
});


test('stricter Donchian breakout requires ADX35 and relative volume 2x', () => {
  const bars=Array.from({length:700},(_,i)=>{
    const close=50+i*0.25;
    return {time:i*14400000,open:close-0.05,high:close+0.5,low:close-0.5,close,volume:1200};
  });
  const i=650, priorHigh=Math.max(...bars.slice(i-55,i).map(z=>z.high));
  bars[i]={time:i*14400000,open:priorHigh+0.1,high:priorHigh+2,low:priorHigh,close:priorHigh+1.8,volume:3000};
  const x=indicators(bars);
  assert.ok(x.adx[i]>=35);
  assert.equal(signalAt(bars,x,i,'donchian_adx35_vol20'),1);
});
