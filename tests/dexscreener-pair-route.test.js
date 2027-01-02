import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/dexscreener/discovery.js';

function response(){return{statusCode:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v;},status(c){this.statusCode=c;return this;},json(v){this.body=v;return this;}};}

test('consolidated pair mode rejects malformed pair addresses', async()=>{
 const res=response();
 await handler({method:'GET',query:{mode:'pair',chain:'solana',pair:'bad'}},res);
 assert.equal(res.statusCode,400);
});

test('consolidated pair mode returns a validated live quote', async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async url=>{
  assert.ok(String(url).includes('/latest/dex/pairs/solana/PairAddress123'));
  return{ok:true,status:200,text:async()=>JSON.stringify({pairs:[{priceUsd:'0.0123',liquidity:{usd:45000},volume:{h1:9000},txns:{h1:{buys:22,sells:8}},priceChange:{h1:4.2}}]})};
 };
 try{
  const res=response();
  await handler({method:'GET',query:{mode:'pair',chain:'solana',pair:'PairAddress123'}},res);
  assert.equal(res.statusCode,200);
  assert.equal(res.body.pair.priceUsd,0.0123);
  assert.equal(res.body.pair.liquidityUsd,45000);
  assert.equal(res.headers['Cache-Control'],'no-store, max-age=0');
 }finally{globalThis.fetch=old;}
});

test('consolidated pair mode rejects unusable price responses', async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({pairs:[{priceUsd:'0'}]})});
 try{
  const res=response();
  await handler({method:'GET',query:{mode:'pair',chain:'base',pair:'0xPairAddress123'}},res);
  assert.equal(res.statusCode,502);
 }finally{globalThis.fetch=old;}
});
