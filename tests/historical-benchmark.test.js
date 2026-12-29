import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, rsi, metric, simulate, portfolioMetric } from '../scripts/historical-benchmark.mjs';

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
