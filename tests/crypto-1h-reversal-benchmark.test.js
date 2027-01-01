import test from 'node:test';
import assert from 'node:assert/strict';
import { signalAt, simulate, metrics, portfolio, variants, completedHourEnd } from '../scripts/crypto-1h-reversal-benchmark.mjs';

function barsWithShock(direction=-1){
 const out=[];let close=100;
 for(let i=0;i<240;i++){
  const open=close,step=i===220?direction*2:0.03*Math.sin(i/3);
  close=open*Math.exp(step/100);
  out.push({time:i*3600000,open,high:Math.max(open,close)*1.002,low:Math.min(open,close)*0.998,close,volume:1000});
 }
 return out;
}

test('hourly reversal fades an extreme completed hourly return',()=>{
 const b=barsWithShock(-1),v={z:1.5,regime:false};
 const s=signalAt(b,220,v);
 assert.equal(s.side,'LONG');
 assert.ok(s.z < -1.5);
});

test('hourly reversal signal is not generated before enough warmup data',()=>{
 assert.equal(signalAt(barsWithShock(),100,{z:1.5,regime:false}),null);
});

test('reversal simulator enters at the next candle open, not the signal close',()=>{
 const b=barsWithShock(-1);
 b[221]={...b[221],open:97,high:98,low:95,close:96};
 const v={id:'test',z:1.5,hold:2,stopAtr:1.25,targetAtr:1.25,regime:false};
 const ts=simulate(b,v,220,239,0,0);
 assert.ok(ts.length>0);
 assert.equal(ts[0].entryTime,b[221].time);
 assert.equal(ts[0].entry,b[221].open);
});

test('reversal simulator charges both-side fees and slippage',()=>{
 const b=barsWithShock(-1);
 const v={id:'test',z:1.5,hold:2,stopAtr:1.25,targetAtr:1.25,regime:false};
 const free=simulate(b,v,220,239,0,0),costed=simulate(b,v,220,239,.001,.0002);
 if(free.length&&costed.length)assert.ok(costed[0].netPct<free[0].netPct);
});

test('metrics report win rate, profit factor, expectancy and drawdown',()=>{
 const m=metrics([{exitTime:1,netPct:2},{exitTime:2,netPct:-1},{exitTime:3,netPct:1}]);
 assert.equal(m.trades,3);
 assert.ok(m.winRatePct>0&&m.winRatePct<100);
 assert.ok(m.profitFactor>0);
 assert.ok(Number.isFinite(m.expectancyUsd));
 assert.ok(m.maxDrawdownPct>=0);
});

test('portfolio model respects maximum concurrent positions and gross exposure',()=>{
 const ts=Array.from({length:10},(_,i)=>({entryTime:1,exitTime:10,netPct:1,stopDistancePct:.02}));
 const p=portfolio(ts,.001,2,.9);
 assert.equal(p.trades,2);
 assert.equal(p.skipped,8);
});

test('benchmark includes multiple reversal thresholds and holding windows',()=>{
 assert.ok(variants.length>=6);
 assert.ok(variants.some(v=>v.z===1.5));
 assert.ok(variants.some(v=>v.z===2.5));
 assert.ok(variants.some(v=>v.hold===4));
});


test('benchmark excludes the currently forming hourly candle',()=>{
 const now=Date.UTC(2027,0,2,12,34,56);
 assert.equal(completedHourEnd(now),Date.UTC(2027,0,2,11,59,59));
});

test('benchmark rejects malformed or non-positive signal candles',()=>{
 const b=barsWithShock(-1);
 b[220]={...b[220],low:0};
 assert.equal(signalAt(b,220,{z:1.5,regime:false}),null);
});
