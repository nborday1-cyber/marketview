#!/usr/bin/env node
/**
 * MarketView 14.1 expanded alternative-strategy research benchmark.
 * Downloads five years of multi-asset Binance candles, then runs
 * independent, chronological, no-lookahead strategy simulations.
 *
 * This is a research harness, not a live execution engine or a promise of profit.
 */
import fs from 'node:fs/promises';

const BASES = ['https://data-api.binance.vision', 'https://api.binance.com'];
const SYMBOLS = (process.env.MV_SYMBOLS || 'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,LINKUSDT,LTCUSDT').split(',').map(x => x.trim().toUpperCase()).filter(Boolean).slice(0,20);
const INTERVAL = process.env.MV_INTERVAL || '4h';
const YEARS = Math.min(5, Math.max(1, Number(process.env.MV_YEARS) || 5));
const MIN_TRADES = Math.max(0, Number(process.env.MV_MIN_TRADES) || 5000);
const FEE_PER_SIDE = Math.max(0, Number(process.env.MV_FEE_PER_SIDE ?? 0.001));       // default 0.10% each side
const SLIPPAGE_PER_SIDE = Math.max(0, Number(process.env.MV_SLIPPAGE_PER_SIDE ?? 0.0002)); // default 0.02% each side
const RISK_FRACTION = 0.01;
const START_EQUITY = 10_000;
function intervalMilliseconds(value=INTERVAL) {
  const match=String(value).match(/^(\d+)([mhdw])$/i);
  if(!match) throw new Error('Unsupported candle interval: '+value);
  const units={m:60_000,h:3_600_000,d:86_400_000,w:604_800_000};
  return Number(match[1])*units[match[2].toLowerCase()];
}
function completedCandleEnd(now=Date.now(), interval=INTERVAL) { return Math.floor(now/intervalMilliseconds(interval))*intervalMilliseconds(interval)-1; }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function ema(values, period) {
  const out = Array(values.length).fill(null), k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) continue;
    if (i < period) { seed += v; if (i === period - 1) out[i] = seed / period; }
    else out[i] = out[i - 1] + k * (v - out[i - 1]);
  }
  return out;
}
function rsi(values, period = 14) {
  const out = Array(values.length).fill(null);
  let gain = 0, loss = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1], up = Math.max(0, d), dn = Math.max(0, -d);
    if (i <= period) { gain += up; loss += dn; if (i === period) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss); }
    else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + dn) / period;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
  }
  return out;
}
function atr(bars, period = 14) {
  const tr = bars.map((b, i) => i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)));
  return ema(tr, period);
}
function adxProxy(bars, period = 14) {
  const out = Array(bars.length).fill(null);
  for (let i = period; i < bars.length; i++) {
    let plus = 0, minus = 0, range = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const up = bars[j].high - bars[j - 1].high, dn = bars[j - 1].low - bars[j].low;
      plus += up > dn && up > 0 ? up : 0;
      minus += dn > up && dn > 0 ? dn : 0;
      range += Math.max(bars[j].high - bars[j].low, Math.abs(bars[j].high - bars[j - 1].close), Math.abs(bars[j].low - bars[j - 1].close));
    }
    const p = range ? 100 * plus / range : 0, m = range ? 100 * minus / range : 0;
    out[i] = p + m ? 100 * Math.abs(p - m) / (p + m) : 0;
  }
  return out;
}
function indicators(bars) {
  const c = bars.map(b => b.close), e12 = ema(c, 12), e26 = ema(c, 26);
  const macd = c.map((_, i) => e12[i] == null || e26[i] == null ? null : e12[i] - e26[i]);
  const macdSignal = ema(macd.map(v => v ?? 0), 9);
  const typical = bars.map(b => (b.high + b.low + b.close) / 3), cci = Array(bars.length).fill(null);
  for (let i = 19; i < bars.length; i++) {
    const window = typical.slice(i - 19, i + 1), mean = window.reduce((a, v) => a + v, 0) / 20;
    const deviation = window.reduce((a, v) => a + Math.abs(v - mean), 0) / 20;
    cci[i] = deviation > 0 ? (typical[i] - mean) / (0.015 * deviation) : 0;
  }
  return { e9: ema(c, 9), e12, e20: ema(c, 20), e21: ema(c, 21), e26, e50: ema(c, 50), e200: ema(c, 200), rsi: rsi(c), rsi2: rsi(c, 2), atr: atr(bars), adx: adxProxy(bars), macd, macdSignal, cci };
}
function strategyTargetR(id) { const match=String(id).match(/__tp(\d+)$/); return match ? Number(match[1])/100 : 1; }
function baseStrategyId(id) { return String(id).replace(/__tp\d+$/,''); }
function signalAt(bars, x, i, id) {
  const b = bars[i], p = bars[i - 1], {e9,e20,e21,e50,e200,rsi:r,rsi2,atr:a,adx,macd,macdSignal,cci} = x;
  if (!b || !p || !a[i] || !e200[i] || r[i] == null) return 0;
  const dir = e20[i] > e50[i] ? 1 : e20[i] < e50[i] ? -1 : 0;
  const prevHigh = Math.max(...bars.slice(i - 20, i).map(z => z.high));
  const prevLow = Math.min(...bars.slice(i - 20, i).map(z => z.low));
  const prevHigh55 = Math.max(...bars.slice(i - 55, i).map(z => z.high));
  const prevLow55 = Math.min(...bars.slice(i - 55, i).map(z => z.low));
  const momentum42 = bars[i - 42]?.close > 0 ? b.close / bars[i - 42].close - 1 : 0;
  const momentum60 = bars[i - 60]?.close > 0 ? b.close / bars[i - 60].close - 1 : 0;
  const momentum180 = bars[i - 180]?.close > 0 ? b.close / bars[i - 180].close - 1 : 0;
  const momentum540 = bars[i - 540]?.close > 0 ? b.close / bars[i - 540].close - 1 : 0;
  const volBase = bars.slice(i - 20, i).reduce((s,z) => s + z.volume, 0) / 20;
  const relVol = volBase > 0 ? b.volume / volBase : 0;
  const mean = bars.slice(i - 20, i).reduce((s,z) => s + z.close, 0) / 20;
  const variance = bars.slice(i - 20, i).reduce((s,z) => s + (z.close - mean) ** 2, 0) / 20;
  const z = variance > 0 ? (b.close - mean) / Math.sqrt(variance) : 0;
  const bbStd = Math.sqrt(variance), lowerBand = mean - 2 * bbStd, upperBand = mean + 2 * bbStd;
  const prevBandBars = bars.slice(i - 21, i - 1);
  const prevMean = prevBandBars.reduce((sum, bar) => sum + bar.close, 0) / 20;
  const prevVariance = prevBandBars.reduce((sum, bar) => sum + (bar.close - prevMean) ** 2, 0) / 20;
  const prevLower = prevMean - 2 * Math.sqrt(prevVariance), prevUpper = prevMean + 2 * Math.sqrt(prevVariance);
  const prevRsi = r[i - 1], prevRsi2 = rsi2[i - 1];
  const stochastic = (bars.slice(i - 13, i + 1).reduce((m, bar) => Math.max(m, bar.high), -Infinity) - bars.slice(i - 13, i + 1).reduce((m, bar) => Math.min(m, bar.low), Infinity)) > 0 ? 100 * (b.close - bars.slice(i - 13, i + 1).reduce((m, bar) => Math.min(m, bar.low), Infinity)) / (bars.slice(i - 13, i + 1).reduce((m, bar) => Math.max(m, bar.high), -Infinity) - bars.slice(i - 13, i + 1).reduce((m, bar) => Math.min(m, bar.low), Infinity)) : 50;
  const prevStochBars = bars.slice(i - 14, i);
  const prevStochHigh = Math.max(...prevStochBars.map(bar => bar.high)), prevStochLow = Math.min(...prevStochBars.map(bar => bar.low));
  const prevStochastic = prevStochHigh > prevStochLow ? 100 * (p.close - prevStochLow) / (prevStochHigh - prevStochLow) : 50;
  switch (id) {
    case 'trend': return dir === 1 && adx[i] >= 18 && b.close > e20[i] && r[i] > 50 && r[i] < 72 ? 1 : dir === -1 && adx[i] >= 18 && b.close < e20[i] && r[i] < 50 && r[i] > 28 ? -1 : 0;
    case 'breakout': return b.close > prevHigh && relVol >= 1.15 ? 1 : b.close < prevLow && relVol >= 1.15 ? -1 : 0;
    case 'pullback': return dir === 1 && b.low <= e20[i] && b.close > e20[i] && r[i] > 48 ? 1 : dir === -1 && b.high >= e20[i] && b.close < e20[i] && r[i] < 52 ? -1 : 0;
    case 'momentum': return e9[i] > e21[i] && e21[i] > e50[i] && r[i] >= 52 && r[i] <= 72 ? 1 : e9[i] < e21[i] && e21[i] < e50[i] && r[i] <= 48 && r[i] >= 28 ? -1 : 0;
    case 'mean_reversion': return adx[i] < 20 && z < -1.8 && r[i] < 35 ? 1 : adx[i] < 20 && z > 1.8 && r[i] > 65 ? -1 : 0;
    case 'donchian': return b.close > prevHigh55 && b.close > e200[i] && e200[i] > e200[i - 20] ? 1 : b.close < prevLow55 && b.close < e200[i] && e200[i] < e200[i - 20] ? -1 : 0;
    case 'ema_trend': return b.close > e200[i] && e50[i] > e200[i] && e50[i] > e50[i - 10] && adx[i] >= 20 ? 1 : b.close < e200[i] && e50[i] < e200[i] && e50[i] < e50[i - 10] && adx[i] >= 20 ? -1 : 0;
    case 'ts_momentum': return momentum60 > 0.06 && b.close > e200[i] ? 1 : momentum60 < -0.06 && b.close < e200[i] ? -1 : 0;
    case 'ts_mom_30d': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 18 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 18 ? -1 : 0;
    case 'ts_mom_30d_adx22': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 22 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 22 ? -1 : 0;
    case 'ts_mom_30d_adx25': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 25 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 25 ? -1 : 0;
    case 'ts_mom_30d_adx26': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 26 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 26 ? -1 : 0;
    case 'ts_mom_30d_adx27': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 27 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 27 ? -1 : 0;
    case 'ts_mom_30d_adx28': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 28 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 28 ? -1 : 0;
    case 'ts_mom_30d_adx30': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 30 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 30 ? -1 : 0;
    case 'ts_mom_30d_adx35': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 35 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 35 ? -1 : 0;
    case 'ts_mom_30d_adx40': return momentum180 > 0.08 && b.close > e200[i] && adx[i] >= 40 ? 1 : momentum180 < -0.08 && b.close < e200[i] && adx[i] >= 40 ? -1 : 0;
    case 'ts_mom_90d': return momentum540 > 0.15 && b.close > e200[i] ? 1 : momentum540 < -0.15 && b.close < e200[i] ? -1 : 0;
    case 'rsi2_meanrev': return e200[i] && b.close > e200[i] && rsi2[i] < 8 && rsi2[i - 1] >= 8 ? 1 : e200[i] && b.close < e200[i] && rsi2[i] > 92 && rsi2[i - 1] <= 92 ? -1 : 0;
    case 'rsi_pullback': return b.close > e200[i] && e50[i] > e200[i] && prevRsi < 40 && r[i] >= 40 ? 1 : b.close < e200[i] && e50[i] < e200[i] && prevRsi > 60 && r[i] <= 60 ? -1 : 0;
    case 'bb_reentry': return adx[i] < 25 && b.close > e200[i] && p.close < prevLower && b.close > lowerBand ? 1 : adx[i] < 25 && b.close < e200[i] && p.close > prevUpper && b.close < upperBand ? -1 : 0;
    case 'stoch_pullback': return b.close > e200[i] && e50[i] > e200[i] && prevStochastic < 20 && stochastic >= 20 ? 1 : b.close < e200[i] && e50[i] < e200[i] && prevStochastic > 80 && stochastic <= 80 ? -1 : 0;
    case 'ema_rsi_reclaim': return b.close > e20[i] && e50[i] > e200[i] && prevRsi < 45 && r[i] >= 45 ? 1 : b.close < e20[i] && e50[i] < e200[i] && prevRsi > 55 && r[i] <= 55 ? -1 : 0;
    case 'macd_pullback': return b.close > e200[i] && e50[i] > e200[i] && macd[i] > macdSignal[i] && macd[i - 1] <= macdSignal[i - 1] && r[i] < 68 ? 1 : b.close < e200[i] && e50[i] < e200[i] && macd[i] < macdSignal[i] && macd[i - 1] >= macdSignal[i - 1] && r[i] > 32 ? -1 : 0;
    case 'cci_pullback': return b.close > e200[i] && e50[i] > e200[i] && cci[i - 1] < -100 && cci[i] >= -100 ? 1 : b.close < e200[i] && e50[i] < e200[i] && cci[i - 1] > 100 && cci[i] <= 100 ? -1 : 0;
    case 'keltner_reentry': return b.close > e200[i] && e50[i] > e200[i] && p.close < e20[i - 1] - 1.5 * a[i - 1] && b.close > e20[i] - 1.5 * a[i] ? 1 : b.close < e200[i] && e50[i] < e200[i] && p.close > e20[i - 1] + 1.5 * a[i - 1] && b.close < e20[i] + 1.5 * a[i] ? -1 : 0;
    case 'vol_squeeze_breakout':
    case 'vol_squeeze_q15':
    case 'vol_squeeze_q20':
    case 'vol_squeeze_q30': {
      if (i < 320) return 0;
      const recentAtr = bars.slice(i - 10, i).reduce((sum, _, k) => sum + (x.atr[i - 10 + k] || 0), 0) / 10;
      const history = bars.slice(i - 110, i - 10).map((_, k) => x.atr[i - 110 + k]).filter(Number.isFinite).sort((u,v)=>u-v);
      if (!history.length) return 0;
      const quantile = id === 'vol_squeeze_q15' ? 0.15 : id === 'vol_squeeze_q20' ? 0.20 : id === 'vol_squeeze_q30' ? 0.30 : 0.25;
      const volumeThreshold = id === 'vol_squeeze_q30' ? 1.5 : 1.3;
      const q = history[Math.floor((history.length - 1) * quantile)];
      const compressed = recentAtr <= q;
      return compressed && b.close > prevHigh && relVol >= volumeThreshold && b.close > e200[i] ? 1
        : compressed && b.close < prevLow && relVol >= volumeThreshold && b.close < e200[i] ? -1 : 0;
    }
    case 'liquidity_sweep_reversal': {
      const range = Math.max(1e-12, b.high - b.low);
      const lowerWick = Math.min(b.open, b.close) - b.low;
      const upperWick = b.high - Math.max(b.open, b.close);
      const sweptLow = b.low < prevLow && b.close > prevLow && lowerWick / range >= 0.35;
      const sweptHigh = b.high > prevHigh && b.close < prevHigh && upperWick / range >= 0.35;
      return sweptLow && relVol >= 1.2 ? 1 : sweptHigh && relVol >= 1.2 ? -1 : 0;
    }
    case 'failed_breakout_reversal': {
      const range = Math.max(1e-12, b.high - b.low);
      const failedHigh = b.high > prevHigh55 && b.close < prevHigh55 && (b.high - b.close) / range >= 0.5;
      const failedLow = b.low < prevLow55 && b.close > prevLow55 && (b.close - b.low) / range >= 0.5;
      return failedLow && relVol >= 1.15 ? 1 : failedHigh && relVol >= 1.15 ? -1 : 0;
    }
    case 'range_expansion_followthrough':
    case 'range_expansion_15x':
    case 'range_expansion_20x':
    case 'range_expansion_15x_v12':
    case 'range_expansion_20x_v18':
    case 'range_expansion_adx20': {
      const ranges = bars.slice(i - 20, i).map((bar, k) => Math.max(bar.high - bar.low, Math.abs(bar.high - bars[i - 21 + k].close), Math.abs(bar.low - bars[i - 21 + k].close))).sort((u,v)=>u-v);
      const medianRange = ranges[Math.floor(ranges.length / 2)] || 0;
      const currentRange = Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
      const closeLocation = (b.close - b.low) / Math.max(1e-12, b.high - b.low);
      const config = {
        range_expansion_followthrough: [1.8,1.5,0.8],
        range_expansion_15x: [1.5,1.5,0.8],
        range_expansion_20x: [2.0,1.5,0.8],
        range_expansion_15x_v12: [1.5,1.2,0.75],
        range_expansion_20x_v18: [2.0,1.8,0.85],
        range_expansion_adx20: [2.0,1.5,0.8]
      }[id];
      const expansion = currentRange >= medianRange * config[0] && relVol >= config[1];
      const trendStrengthOk = id !== 'range_expansion_adx20' || adx[i] >= 20;
      return trendStrengthOk && expansion && closeLocation >= config[2] && b.close > e200[i] ? 1
        : trendStrengthOk && expansion && closeLocation <= 1-config[2] && b.close < e200[i] ? -1 : 0;
    }
    case 'ctrend_factor': {
      // Research-inspired CTREND proxy: multi-horizon price trend confirmed by volume.
      // This is a transparent rules-based proxy, not a replication of the paper's ML factor.
      const aligned = momentum42 > 0 && momentum180 > 0 && momentum540 > 0 && b.close > e200[i];
      const alignedDown = momentum42 < 0 && momentum180 < 0 && momentum540 < 0 && b.close < e200[i];
      return aligned && relVol >= 0.8 ? 1 : alignedDown && relVol >= 0.8 ? -1 : 0;
    }
    case 'anchor_low_reversal': {
      // Behavioral-anchor proxy: rebound from a rolling 90-day low after a sustained drawdown.
      if (i < 540) return 0;
      const anchorLow = Math.min(...bars.slice(i - 540, i).map(bar => bar.low));
      const priorHigh10 = Math.max(...bars.slice(i - 10, i).map(bar => bar.high));
      const reclaimed = b.close > anchorLow + 2 * a[i] && b.close > priorHigh10;
      return momentum180 < -0.08 && reclaimed && relVol >= 0.8 ? 1 : 0;
    }
    case 'donchian_adx30_vol': {
      const strongTrend = adx[i] >= 30 && e50[i] > e200[i] && e50[i] > e50[i - 10];
      const strongDowntrend = adx[i] >= 30 && e50[i] < e200[i] && e50[i] < e50[i - 10];
      return strongTrend && b.close > prevHigh55 && relVol >= 1.5 ? 1
        : strongDowntrend && b.close < prevLow55 && relVol >= 1.5 ? -1 : 0;
    }
    case 'donchian_adx35_vol20': {
      const strongTrend = adx[i] >= 35 && e50[i] > e200[i] && e50[i] > e50[i - 10];
      const strongDowntrend = adx[i] >= 35 && e50[i] < e200[i] && e50[i] < e50[i - 10];
      return strongTrend && b.close > prevHigh55 && relVol >= 2.0 ? 1
        : strongDowntrend && b.close < prevLow55 && relVol >= 2.0 ? -1 : 0;
    }
    case 'trend_ensemble': {
      const emaSignal = signalAt(bars, x, i, 'ema_trend');
      const momentumSignal = signalAt(bars, x, i, 'ts_mom_30d');
      return emaSignal !== 0 && emaSignal === momentumSignal ? emaSignal : 0;
    }
    default: return 0;
  }
}
function walkForwardWindows(length, initialFraction = 0.60, folds = 4) {
  const start = Math.max(220, Math.floor(length * initialFraction));
  const end = length - 2;
  const size = (end - start) / folds;
  return Array.from({length:folds},(_,i)=>({
    from:Math.floor(start+i*size),
    to:Math.floor(start+(i+1)*size)
  })).filter(w=>w.to>w.from+20);
}
function portfolioMetric(trades, initial = START_EQUITY, riskFraction = 0.0025, maxPositions = 4, maxGrossExposure = 1) {
  const ordered = [...trades].sort((a,b) => a.entryTime - b.entryTime || a.exitTime - b.exitTime);
  let equity = initial, peak = initial, maxDD = 0, wins = 0, grossWin = 0, grossLoss = 0, executed = 0, skipped = 0;
  const active = [];
  const settle = (cutoff) => {
    active.sort((a,b) => a.exitTime - b.exitTime);
    while (active.length && active[0].exitTime <= cutoff) {
      const t = active.shift();
      equity = Math.max(0, equity + t.pnl);
      peak = Math.max(peak, equity);
      maxDD = Math.max(maxDD, peak ? (peak - equity) / peak : 0);
      if (t.pnl > 0) { wins++; grossWin += t.pnl; } else grossLoss += Math.abs(t.pnl);
    }
  };
  for (const t of ordered) {
    settle(t.entryTime);
    if (active.length >= maxPositions || !(t.riskUsd > 0) || !(t.notionalUsd > 0)) { skipped++; continue; }
    const riskUsd = equity * riskFraction;
    const scale = riskUsd / t.riskUsd;
    const notionalUsd = t.notionalUsd * scale;
    const openNotional = active.reduce((sum,p) => sum + p.notionalUsd, 0);
    if (openNotional + notionalUsd > equity * maxGrossExposure || equity <= 0) { skipped++; continue; }
    const pnl = (t.pnl / t.riskUsd) * riskUsd;
    active.push({ exitTime: t.exitTime, pnl, notionalUsd });
    executed++;
  }
  settle(Infinity);
  return {
    trades: executed, skippedTrades: skipped, winRate: executed ? wins / executed * 100 : 0,
    profitFactor: grossLoss ? grossWin / grossLoss : grossWin ? 99 : 0,
    netUsd: equity - initial, returnPct: (equity - initial) / initial * 100,
    realizedMaxDrawdownPct: maxDD * 100, endingEquity: equity,
    riskPerPositionPct: riskFraction * 100, maxConcurrentPositions: maxPositions,
    maxGrossExposure: String(maxGrossExposure) + 'x'
  };
}
function buyHoldMetric(bars, from, to) {
  const start = Math.max(0, Math.min(from + 1, bars.length - 1));
  const end = Math.max(start, Math.min(to, bars.length - 1));
  const entry = bars[start].open, exit = bars[end].close;
  if (!(entry > 0) || !(exit > 0)) return { netUsd: 0, returnPct: 0, maxDrawdownPct: 0 };
  const qty = START_EQUITY / entry;
  const entryFill = entry * (1 + SLIPPAGE_PER_SIDE);
  const exitFill = exit * (1 - SLIPPAGE_PER_SIDE);
  const fees = (entryFill + exitFill) * qty * FEE_PER_SIDE;
  const netUsd = (exitFill - entryFill) * qty - fees;
  let peak = entry, maxDD = 0;
  for (let i = start; i <= end; i++) {
    peak = Math.max(peak, bars[i].close);
    maxDD = Math.max(maxDD, peak ? (peak - bars[i].close) / peak : 0);
  }
  return { netUsd, returnPct: netUsd / START_EQUITY * 100, maxDrawdownPct: maxDD * 100 };
}
function metric(trades, initial = START_EQUITY) {
  let equity = initial, peak = initial, maxDD = 0, wins = 0, grossWin = 0, grossLoss = 0;
  for (const t of trades) {
    equity += t.pnl;
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, peak ? (peak - equity) / peak : 0);
    if (t.pnl > 0) { wins++; grossWin += t.pnl; } else grossLoss += Math.abs(t.pnl);
  }
  const n = trades.length, net = equity - initial;
  return { trades: n, winRate: n ? wins / n * 100 : 0, profitFactor: grossLoss ? grossWin / grossLoss : grossWin ? 99 : 0, expectancyUsd: n ? net / n : 0, netUsd: net, returnPct: net / initial * 100, maxDrawdownPct: maxDD * 100, endingEquity: equity };
}
function simulate(bars, id, from, to, symbol = SYMBOLS[0] || 'BTCUSDT') {
  const signalId=baseStrategyId(id),targetR=strategyTargetR(id);
  const x = indicators(bars), trades = [];
  let i = Math.max(from, 220), equity = START_EQUITY, lastExit = i;
  const end = Math.min(to, bars.length - 2);
  const trendMode = ['donchian','ema_trend','ts_momentum','ts_mom_30d','ts_mom_30d_adx22','ts_mom_30d_adx25','ts_mom_30d_adx26','ts_mom_30d_adx27','ts_mom_30d_adx28','ts_mom_30d_adx30','ts_mom_30d_adx35','ts_mom_30d_adx40','ts_mom_90d','trend_ensemble','vol_squeeze_breakout','vol_squeeze_q15','vol_squeeze_q20','vol_squeeze_q30','range_expansion_followthrough','range_expansion_15x','range_expansion_20x','range_expansion_15x_v12','range_expansion_20x_v18','range_expansion_adx20','donchian_adx30_vol','donchian_adx35_vol20','ctrend_factor'].includes(signalId);
  const highWinMode = ['rsi2_meanrev','rsi_pullback','bb_reentry','stoch_pullback','ema_rsi_reclaim','macd_pullback','cci_pullback','keltner_reentry','liquidity_sweep_reversal','failed_breakout_reversal','anchor_low_reversal'].includes(signalId);
  while (i < end) {
    if (i <= lastExit) { i++; continue; }
    const side = signalAt(bars, x, i, signalId);
    if (!side) { i++; continue; }
    const entryBar = bars[i + 1], entry = entryBar.open;
    if (!(entry > 0)) { i++; continue; }
    const riskDist = Math.max(x.atr[i] * (trendMode ? 2.5 : highWinMode ? 1.5 : 1.8), entry * 0.002);
    const stop = entry - side * riskDist;
    const target = trendMode ? null : entry + side * riskDist * (highWinMode ? targetR : 2.2);
    const riskUsd = equity * RISK_FRACTION;
    const qty = Math.min(riskUsd / riskDist, equity / entry);
    let exit = entry, exitIndex = Math.min(i + (trendMode ? 180 : highWinMode ? 36 : 48), end), reason = 'time';
    for (let j = i + 1; j <= exitIndex; j++) {
      const bar = bars[j];
      let activeStop = stop;
      if (trendMode && j > i + 1 && x.atr[j - 1]) {
        const prior = bars.slice(i + 1, j);
        if (side === 1) activeStop = Math.max(stop, Math.max(...prior.map(z => z.high)) - 3 * x.atr[j - 1]);
        else activeStop = Math.min(stop, Math.min(...prior.map(z => z.low)) + 3 * x.atr[j - 1]);
      }
      const stopHit = side === 1 ? bar.low <= activeStop : bar.high >= activeStop;
      const targetHit = !trendMode && (side === 1 ? bar.high >= target : bar.low <= target);
      if (stopHit || targetHit) {
        if (stopHit) { exit = side === 1 ? Math.min(activeStop, bar.open) : Math.max(activeStop, bar.open); reason = 'stop'; }
        else { exit = side === 1 ? Math.max(target, bar.open) : Math.min(target, bar.open); reason = 'target'; }
        exitIndex = j;
        break; // conservative: stop wins if both touched in one candle
      }
      if (trendMode && j >= i + 20) {
        const prior20 = bars.slice(j - 20, j);
        const channelExit = side === 1 ? bar.close < Math.min(...prior20.map(z => z.low)) : bar.close > Math.max(...prior20.map(z => z.high));
        const emaExit = side === 1 ? bar.close < x.e50[j] : bar.close > x.e50[j];
        const momentumLookback = id === 'ts_mom_90d' ? 180 : id.startsWith('ts_mom_30d') ? 60 : 20;
        const momentumExit = side === 1 ? bar.close < bars[j - momentumLookback].close : bar.close > bars[j - momentumLookback].close;
        const shouldExit = id === 'donchian' ? channelExit : id === 'ema_trend' ? emaExit : id === 'trend_ensemble' ? (emaExit || momentumExit) : momentumExit;
        if (shouldExit) {
          exitIndex = Math.min(j + 1, end);
          exit = exitIndex === j ? bar.close : bars[exitIndex].open;
          reason = 'trend_exit';
          break;
        }
      }
      if (j === exitIndex) exit = bar.close;
    }
    const entryFill = entry * (1 + side * SLIPPAGE_PER_SIDE);
    const exitFill = exit * (1 - side * SLIPPAGE_PER_SIDE);
    const gross = (exitFill - entryFill) * side * qty;
    const fees = (entryFill + exitFill) * qty * FEE_PER_SIDE;
    const pnl = gross - fees;
    const regime = x.adx[i] >= 22 ? (side === 1 ? 'Bull trend' : 'Bear trend') : 'Range / weak trend';
    const score = Math.max(0, Math.min(100, 45 + Math.min(35, Number(x.adx[i] || 0)) * 0.6 + (rsiDistance(x.rsi[i], side) * 0.2)));
    trades.push({ symbol, strategy: id, side: side === 1 ? 'LONG' : 'SHORT', horizon: 'swing', regime, score, entryTime: entryBar.time, exitTime: bars[exitIndex].time, entry: entryFill, exit: exitFill, stop, target, riskUsd, notionalUsd: entryFill * qty, reason, pnl, returnOnEquityPct: pnl / equity * 100 });
    equity = Math.max(0, equity + pnl);
    lastExit = exitIndex;
    i = exitIndex + 1;
  }
  return trades;
}
function rsiDistance(value, side) { return Number.isFinite(value) ? Math.max(0, 100 - Math.abs(value - (side === 1 ? 60 : 40))) : 0; }
async function fetchHistory(symbol) {
  const end = completedCandleEnd(), start = end - YEARS * 365.25 * 86400_000, rows = [];
  let cursor = start, baseIndex = 0;
  while (cursor < end) {
    const params = new URLSearchParams({ symbol, interval: INTERVAL, startTime: String(Math.floor(cursor)), endTime: String(end), limit: '1000' });
    let payload, lastError;
    for (const base of BASES) {
      try {
        const response = await fetch(base + '/api/v3/klines?' + params, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(base + ' HTTP ' + response.status);
        payload = await response.json(); break;
      } catch (e) { lastError = e; }
    }
    if (!Array.isArray(payload)) throw new Error('Historical data fetch failed: ' + (lastError?.message || 'unknown error'));
    if (!payload.length) break;
    for (const k of payload) rows.push({ time: Number(k[0]), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] });
    const next = Number(payload.at(-1)[0]) + 1;
    if (next <= cursor) throw new Error('Pagination did not advance; refusing duplicate/infinite data loop.');
    cursor = next; baseIndex++;
    if (baseIndex % 10 === 0) console.log(symbol, 'fetched', rows.length, 'candles…');
    if (payload.length < 1000) break;
    await sleep(120);
  }
  const unique = [...new Map(rows.map(x => [x.time, x])).values()].sort((a,b) => a.time - b.time);
  return unique.filter((x,i) => i === 0 || x.time > unique[i-1].time);
}
export { ema, rsi, atr, indicators, metric, simulate, signalAt, portfolioMetric, walkForwardWindows, intervalMilliseconds, completedCandleEnd, strategyTargetR, baseStrategyId };

async function main() {
  console.log(`MarketView research · ${SYMBOLS.join(', ')} · ${INTERVAL} · last ${YEARS} years`);
  const assetResults = [], researchMemory = [], walkForwardTrades = [];
  const wfStrategies = ['range_expansion_20x','range_expansion_20x_v18','range_expansion_adx20','donchian_adx30_vol','donchian_adx35_vol20','ts_mom_30d_adx30','vol_squeeze_q30','ts_mom_30d_adx22','ts_mom_30d_adx25','ts_mom_30d_adx26','ts_mom_30d_adx27','ts_mom_30d_adx28'];
  if (process.env.MV_TARGET_SEARCH === '1') for (const id of ['keltner_reentry','rsi_pullback','cci_pullback']) for (const target of [35,50,65,80]) wfStrategies.push(id+'__tp'+target);
  for (const symbol of SYMBOLS) {
    try {
      const bars = await fetchHistory(symbol);
      if (bars.length < 1000) { console.warn(symbol, 'skipped: only', bars.length, 'candles'); continue; }
      const warm = Math.max(220, Math.floor(bars.length * 0.60)), validationEnd = Math.floor(bars.length * 0.80);
      const ids = ['trend','breakout','pullback','momentum','mean_reversion','donchian','ema_trend','ts_momentum','ts_mom_30d','ts_mom_30d_adx22','ts_mom_30d_adx25','ts_mom_30d_adx26','ts_mom_30d_adx27','ts_mom_30d_adx28','ts_mom_30d_adx30','ts_mom_30d_adx35','ts_mom_30d_adx40','ts_mom_90d','trend_ensemble','rsi2_meanrev','rsi_pullback','bb_reentry','stoch_pullback','ema_rsi_reclaim','macd_pullback','cci_pullback','keltner_reentry','vol_squeeze_breakout','vol_squeeze_q15','vol_squeeze_q20','vol_squeeze_q30','liquidity_sweep_reversal','failed_breakout_reversal','range_expansion_followthrough','range_expansion_15x','range_expansion_20x','range_expansion_15x_v12','range_expansion_20x_v18','range_expansion_adx20','donchian_adx30_vol','donchian_adx35_vol20','ctrend_factor','anchor_low_reversal'];
      if (process.env.MV_TARGET_SEARCH === '1') {
        const highWinIds=['rsi2_meanrev','rsi_pullback','bb_reentry','stoch_pullback','ema_rsi_reclaim','macd_pullback','cci_pullback','keltner_reentry','liquidity_sweep_reversal','failed_breakout_reversal','anchor_low_reversal'];
        for (const id of highWinIds) for (const target of [35,50,65,80]) ids.push(id+'__tp'+target);
      }
      const wfWindows = walkForwardWindows(bars.length);
      for (const wfStrategy of wfStrategies) {
        for (let fold=0;fold<wfWindows.length;fold++) {
          const window=wfWindows[fold];
          const wfTrades=simulate(bars,wfStrategy,window.from,window.to,symbol);
          walkForwardTrades.push(...wfTrades.map(t=>({...t,walkForwardStrategy:wfStrategy,walkForwardFold:fold+1})));
        }
      }
      for (const id of ids) {
        const all = simulate(bars, id, 220, bars.length - 2, symbol);
        const training = simulate(bars, id, 220, warm, symbol);
        const validation = simulate(bars, id, warm, validationEnd, symbol);
        const test = simulate(bars, id, validationEnd, bars.length - 2, symbol);
        assetResults.push({ symbol, candles: bars.length, firstCandle: new Date(bars[0].time).toISOString(), lastCandle: new Date(bars.at(-1).time).toISOString(), strategy:id, all:metric(all), training:metric(training), validation:metric(validation), untouchedTest:metric(test), buyHold: { training: buyHoldMetric(bars, 220, warm), validation: buyHoldMetric(bars, warm, validationEnd), untouchedTest: buyHoldMetric(bars, validationEnd, bars.length - 2) } });
        researchMemory.push(...all.map(t => ({...t, split: t.entryTime <= bars[warm].time ? 'training' : t.entryTime <= bars[validationEnd].time ? 'validation' : 'untouchedTest', status:'RESOLVED', source:'backtest_research', verified:false, realizedPct:t.returnOnEquityPct, realizedR: t.riskUsd > 0 ? t.pnl / t.riskUsd : null })));
      }
    } catch (error) {
      console.warn(symbol, 'skipped due to data error:', error.message);
    }
  }
  const portfolioResults = [];
  for (const strategy of [...new Set(researchMemory.map(t => t.strategy))]) {
    const strategyTrades = researchMemory.filter(t => t.strategy === strategy);
    for (const split of ['training','validation','untouchedTest']) {
      portfolioResults.push({ strategy, split, ...portfolioMetric(strategyTrades.filter(t => t.split === split)) });
    }
  }
  const diversifiedPortfolioResults = [];
  for (const strategy of [...new Set(researchMemory.map(t => t.strategy))]) {
    const strategyTrades = researchMemory.filter(t => t.strategy === strategy);
    for (const split of ['training','validation','untouchedTest']) {
      diversifiedPortfolioResults.push({ strategy, split, ...portfolioMetric(strategyTrades.filter(t => t.split === split), START_EQUITY, 0.001, 9, 0.9) });
    }
  }
  const yearlyPortfolioResults = [];
  const years = [...new Set(researchMemory.map(t => new Date(t.entryTime).getUTCFullYear()))].sort((a,b) => a-b);
  for (const strategy of [...new Set(researchMemory.map(t => t.strategy))]) {
    const strategyTrades = researchMemory.filter(t => t.strategy === strategy);
    for (const year of years) {
      const yearTrades = strategyTrades.filter(t => new Date(t.entryTime).getUTCFullYear() === year);
      if (yearTrades.length) yearlyPortfolioResults.push({ strategy, year, ...portfolioMetric(yearTrades, START_EQUITY, 0.001, 9, 0.9) });
    }
  }
  const strategyAssessment = [];
  for (const strategy of [...new Set(portfolioResults.map(x => x.strategy))]) {
    const conservative = Object.fromEntries(['training','validation','untouchedTest'].map(split => [split, portfolioResults.find(x => x.strategy === strategy && x.split === split)]));
    const diversified = Object.fromEntries(['training','validation','untouchedTest'].map(split => [split, diversifiedPortfolioResults.find(x => x.strategy === strategy && x.split === split)]));
    const failuresFor = model => {
      const failures = [];
      const train = model.training, val = model.validation, test = model.untouchedTest;
      if (!train || train.profitFactor < 1.0) failures.push('training PF below 1.00');
      if (!val || val.profitFactor < 1.10) failures.push('validation PF below 1.10');
      if (!test || test.trades < 200) failures.push('fewer than 200 executed test trades');
      if (!test || test.profitFactor < 1.10) failures.push('test PF below 1.10');
      if (!test || test.netUsd <= 0) failures.push('test net P&L is not positive');
      if (!test || test.realizedMaxDrawdownPct > 20) failures.push('test realized drawdown exceeds 20%');
      return failures;
    };
    const conservativeFailures = failuresFor(conservative);
    const diversifiedFailures = failuresFor(diversified);
    strategyAssessment.push({
      strategy,
      status: !conservativeFailures.length && !diversifiedFailures.length ? 'historical_candidate_only' : 'not_qualified',
      conservative: { status: conservativeFailures.length ? 'not_qualified' : 'historical_candidate_only', failures: conservativeFailures, trainingPF: conservative.training?.profitFactor ?? null, validationPF: conservative.validation?.profitFactor ?? null, testTrades: conservative.untouchedTest?.trades ?? 0, testPF: conservative.untouchedTest?.profitFactor ?? null, testNetUsd: conservative.untouchedTest?.netUsd ?? null, testDrawdownPct: conservative.untouchedTest?.realizedMaxDrawdownPct ?? null },
      diversified: { status: diversifiedFailures.length ? 'not_qualified' : 'historical_candidate_only', failures: diversifiedFailures, trainingPF: diversified.training?.profitFactor ?? null, validationPF: diversified.validation?.profitFactor ?? null, testTrades: diversified.untouchedTest?.trades ?? 0, testPF: diversified.untouchedTest?.profitFactor ?? null, testNetUsd: diversified.untouchedTest?.netUsd ?? null, testDrawdownPct: diversified.untouchedTest?.realizedMaxDrawdownPct ?? null }
    });
  }
  const highWinTargetAssessment = [...new Set(assetResults.map(x=>x.strategy).filter(id=>/__tp\\d+$/.test(id)))].map(strategy=>{
    const model=Object.fromEntries(['training','validation','untouchedTest'].map(split=>[split,portfolioResults.find(x=>x.strategy===strategy&&x.split===split)]));
    const failures=[];
    if(!model.training||model.training.winRate<70) failures.push('training win rate below 70%');
    if(!model.validation||model.validation.winRate<70) failures.push('validation win rate below 70%');
    if(!model.untouchedTest||model.untouchedTest.winRate<75) failures.push('untouched test win rate below 75%');
    if(!model.training||model.training.profitFactor<1.10) failures.push('training PF below 1.10');
    if(!model.validation||model.validation.profitFactor<1.10) failures.push('validation PF below 1.10');
    if(!model.untouchedTest||model.untouchedTest.profitFactor<1.10) failures.push('test PF below 1.10');
    if(!model.untouchedTest||model.untouchedTest.trades<100) failures.push('fewer than 100 test trades');
    if(!model.untouchedTest||model.untouchedTest.netUsd<=0) failures.push('test net P&L is not positive');
    if(!model.untouchedTest||model.untouchedTest.realizedMaxDrawdownPct>10) failures.push('test drawdown above 10%');
    return {strategy,targetR:strategyTargetR(strategy),status:failures.length?'not_qualified':'historical_high_win_candidate_only',failures,training:model.training,validation:model.validation,untouchedTest:model.untouchedTest};
  });
  const walkForwardWindowsUsed = walkForwardWindows(Math.min(...assetResults.map(x=>x.candles)));
  const walkForwardCandidates = wfStrategies.map(strategy=>{
    const folds=walkForwardWindowsUsed.map((window,fold)=> {
      const trades=walkForwardTrades.filter(t=>t.walkForwardStrategy===strategy&&t.walkForwardFold===fold+1);
      return {
        fold:fold+1,fromIndex:window.from,toIndex:window.to,
        diversified:portfolioMetric(trades,START_EQUITY,0.001,9,0.9),
        conservative:portfolioMetric(trades,START_EQUITY,0.0025,4,1)
      };
    });
    const failures=[];
    if(folds.length!==4)failures.push('four complete walk-forward folds not available');
    if(folds.some(f=>f.diversified.trades<25))failures.push('fewer than 25 diversified trades in a fold');
    if(folds.some(f=>f.diversified.profitFactor<1.05))failures.push('diversified fold PF below 1.05');
    if(folds.some(f=>f.diversified.netUsd<=0))failures.push('negative diversified fold net P&L');
    if(folds.some(f=>f.diversified.realizedMaxDrawdownPct>10))failures.push('diversified fold drawdown above 10%');
    return {strategy,fixedParameters:true,status:failures.length?'not_qualified':'historical_walk_forward_candidate_only',failures,folds};
  });
  const aggregateTrades = researchMemory.length;
  const output = {
    generatedAt: new Date().toISOString(), symbolsRequested: SYMBOLS, interval: INTERVAL, yearsRequested: YEARS,
    assetsCompleted: [...new Set(assetResults.map(x => x.symbol))],
    totalCandles: [...new Map(assetResults.map(x => [x.symbol,x.candles])).values()].reduce((a,b)=>a+b,0),
    requestedMinimumTrades: MIN_TRADES, aggregateTrades,
    costModel: { feePerSidePct: FEE_PER_SIDE * 100, slippagePerSidePct: SLIPPAGE_PER_SIDE * 100, riskPerTradePct: RISK_FRACTION * 100, leverage: 1, sameBarStopTarget: 'stop-first' },
    methodology: 'Signals use candle i close; entry is candle i+1 open. Eight high-win-rate mean-reversion/pullback candidates (RSI-2, RSI pullback, Bollinger re-entry, stochastic pullback, EMA-RSI reclaim, MACD pullback, CCI pullback, Keltner re-entry) use 1.5 ATR initial stops, 1R targets and a 36-bar time stop; their win rate is reported alongside net expectancy and profit factor so a 60% hit rate cannot hide negative economics. Each asset/strategy has independent chronological 60/20/20 training/validation/untouched-test split. Use training and validation only for selection; never choose using untouched test. Each asset/strategy is first simulated independently for diagnostics; separate portfolioResults then rescale the trades into one shared $10,000 account per strategy and split with 0.25% risk per position, at most four concurrent positions, and 1x gross exposure. Shorts are synthetic directional exposure; historical perpetual funding, borrow, liquidation and market impact are not modelled. This is a research simulation, not live fills. Any historical_candidate_only label is not a live approval; liveApproval remains false until independent forward paper trading and execution-risk validation are complete.',
    results: assetResults,
    portfolioModel: { startingEquityUsd: START_EQUITY, variants: [{name:'conservative',riskPerPositionPct:0.25,maxConcurrentPositions:4,maxGrossExposure:'1x'},{name:'diversified',riskPerPositionPct:0.10,maxConcurrentPositions:9,maxGrossExposure:'0.9x'}], note: 'One shared account per strategy and per chronological split. Trade P&L is rescaled from each isolated asset backtest by its net R multiple. Conservative model: at most four concurrent positions; diversified model: at most nine concurrent positions at 0.10% risk each. Both enforce a gross notional cap no greater than 1x. Drawdown is realized-only, not intratrade mark-to-market.' },
    portfolioResults, diversifiedPortfolioResults, yearlyPortfolioResults, strategyAssessment, highWinTargetAssessment,
    walkForwardCandidates: { candidates:walkForwardCandidates, note:'Four sequential out-of-sample windows after an initial 60% warmup, with parameters fixed. These historical windows are diagnostic, not a future live paper period.' },
    researchMemory: researchMemory.sort((a,b)=>b.exitTime-a.exitTime).slice(0,50000),
    testSetStatus: 'exploratory_not_pristine_due_to_repeated_strategy_search; future forward data required for independent confirmation',
    liveApproval: { approved: false, reason: 'Historical OHLCV backtests alone cannot approve live execution. Forward paper trading, mark-to-market risk, funding/borrow, executable spread and slippage, venue reconciliation, kill-switch and operational validation are mandatory.' },
    tradeCountGatePassed: aggregateTrades >= MIN_TRADES
  };
  await fs.mkdir('artifacts', { recursive: true });
  await fs.writeFile('artifacts/historical-benchmark.json', JSON.stringify(output, null, 2));
  const summary = assetResults.map(x => ({ symbol:x.symbol, strategy:x.strategy, trades:x.all.trades, netUsd:+x.all.netUsd.toFixed(2), winRate:+x.all.winRate.toFixed(1), pf:+x.all.profitFactor.toFixed(2), maxDD:+x.all.maxDrawdownPct.toFixed(1), trainingNetUsd:+x.training.netUsd.toFixed(2), trainingPF:+x.training.profitFactor.toFixed(2), validationNetUsd:+x.validation.netUsd.toFixed(2), validationPF:+x.validation.profitFactor.toFixed(2), testNetUsd:+x.untouchedTest.netUsd.toFixed(2), testTrades:x.untouchedTest.trades, testPF:+x.untouchedTest.profitFactor.toFixed(2), testDD:+x.untouchedTest.maxDrawdownPct.toFixed(1), buyHoldTestNetUsd:+x.buyHold.untouchedTest.netUsd.toFixed(2), buyHoldTestReturnPct:+x.buyHold.untouchedTest.returnPct.toFixed(2), buyHoldTestDD:+x.buyHold.untouchedTest.maxDrawdownPct.toFixed(1) }));
  console.log(JSON.stringify({ assetsCompleted:output.assetsCompleted, totalCandles:output.totalCandles, aggregateTrades, tradeCountGatePassed:output.tradeCountGatePassed, summary }, null, 2));
  if (!output.tradeCountGatePassed) process.exitCode = 2;
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exitCode = 1; });
