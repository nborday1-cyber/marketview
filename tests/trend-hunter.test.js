import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/geckoterminal/discovery.js';

function response() {
  return { headers:{}, statusCode:200, body:null,
    setHeader(k,v){this.headers[k]=v;return this;},
    status(c){this.statusCode=c;return this;},
    json(v){this.body=v;return this;} };
}

test('Trend Hunter rejects invalid chain and pool addresses', async()=>{
  const badChain=response();
  await handler({method:'GET',query:{mode:'trend',network:'unknown',pool:'0x1111111111111111111111111111111111111111'}},badChain);
  assert.equal(badChain.statusCode,400);
  const badPool=response();
  await handler({method:'GET',query:{mode:'trend',network:'base',pool:'not-a-pool'}},badPool);
  assert.equal(badPool.statusCode,400);
});

test('Trend Hunter returns a transparent non-executable analysis from OHLCV',async()=>{
  const oldFetch=globalThis.fetch;
  const rows=[];
  for(let i=0;i<40;i++){
    const close=1+(i%2===0?0.001:-0.001)+(i*0.00005);
    rows.push([1700000000+i*300,close-0.0002,close+0.001,close-0.001,close,100+i]);
  }
  globalThis.fetch=async()=>({ok:true,text:async()=>JSON.stringify({data:{attributes:{ohlcv_list:rows}}})});
  try{
    const res=response();
    await handler({method:'GET',query:{mode:'trend',network:'base',pool:'0x1111111111111111111111111111111111111111'}},res);
    assert.equal(res.statusCode,200);
    assert.equal(res.body.analysis.status,'OK');
    assert.equal(res.body.analysis.candleCount,40);
    assert.equal(res.body.analysis.executionEligible,false);
    assert.ok(['BULLISH_BREAKOUT','BEARISH_BREAKDOWN','BULLISH_TREND','BEARISH_TREND','NO_TRADE'].includes(res.body.analysis.signal));
    assert.equal(typeof res.body.analysis.indicators.rsi14,'number');
  } finally {globalThis.fetch=oldFetch;}
});

test('Trend Hunter refuses to infer a trend from too few candles',async()=>{
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,text:async()=>JSON.stringify({data:{attributes:{ohlcv_list:[[1700000000,1,1.1,0.9,1,100]]}}})});
  try{
    const res=response();
    await handler({method:'GET',query:{mode:'trend',network:'solana',pool:'11111111111111111111111111111111'}},res);
    assert.equal(res.statusCode,200);
    assert.equal(res.body.analysis.status,'INSUFFICIENT_DATA');
    assert.equal(res.body.analysis.signal,'NO_TRADE');
  } finally {globalThis.fetch=oldFetch;}
});
