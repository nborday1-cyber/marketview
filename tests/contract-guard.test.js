import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/smart-money.js';

function response() {
  return { headers: {}, statusCode: 200, body: null,
    setHeader(k,v){this.headers[k]=v;return this;},
    status(c){this.statusCode=c;return this;},
    json(v){this.body=v;return this;} };
}
const mint = () => {
  const b = Buffer.alloc(82);
  b.writeUInt32LE(0,0);
  b.writeBigUInt64LE(1000000n,36);
  b[44]=6; b[45]=1; b.writeUInt32LE(0,46);
  return b.toString('base64');
};

test('contract guard rejects unsupported chains and malformed addresses', async () => {
  const a=response();
  await handler({method:'GET',query:{mode:'contract-guard',chain:'unknown',address:'x'}},a);
  assert.equal(a.statusCode,400);
  const b=response();
  await handler({method:'GET',query:{mode:'contract-guard',chain:'solana',address:'bad'}},b);
  assert.equal(b.statusCode,400);
});

test('missing RPC configuration returns warning and never marks token verified', async () => {
  const previous=process.env.SOLANA_RPC_URL;
  delete process.env.SOLANA_RPC_URL;
  try {
    const res=response();
    await handler({method:'GET',query:{mode:'contract-guard',chain:'solana',address:'11111111111111111111111111111111'}},res);
    assert.equal(res.statusCode,503);
    assert.equal(res.body.status,'WARNING');
    assert.equal(res.body.verified,false);
    assert.equal(res.body.requiredEnv,'SOLANA_RPC_URL');
  } finally { if(previous===undefined) delete process.env.SOLANA_RPC_URL; else process.env.SOLANA_RPC_URL=previous; }
});

test('Solana mint checks report authorities and holder concentration without claiming VERIFIED', async () => {
  const previous=process.env.SOLANA_RPC_URL;
  const oldFetch=globalThis.fetch;
  process.env.SOLANA_RPC_URL='https://rpc.example.invalid';
  globalThis.fetch=async (_url,opts)=>{
    const payload=JSON.parse(opts.body);
    const result=payload.method==='getAccountInfo'
      ? {value:{owner:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',data:[mint(),'base64']}}
      : {value:[{amount:'600000'},{amount:'100000'}]};
    return {ok:true,json:async()=>({jsonrpc:'2.0',id:1,result})};
  };
  try {
    const res=response();
    await handler({method:'GET',query:{mode:'contract-guard',chain:'solana',address:'11111111111111111111111111111111'}},res);
    assert.equal(res.statusCode,200);
    assert.equal(res.body.status,'WARNING');
    assert.equal(res.body.verified,false);
    assert.equal(res.body.authorities.mint,'REVOKED');
    assert.equal(res.body.authorities.freeze,'REVOKED');
    assert.equal(res.body.holderConcentration.top20Share,0.7);
    assert.ok(res.body.checks.liquidityLock==='UNVERIFIED');
  } finally {
    globalThis.fetch=oldFetch;
    if(previous===undefined) delete process.env.SOLANA_RPC_URL; else process.env.SOLANA_RPC_URL=previous;
  }
});

test('RPC failures remain warnings and cannot approve a token', async () => {
  const previous=process.env.BASE_RPC_URL, oldFetch=globalThis.fetch;
  process.env.BASE_RPC_URL='https://rpc.example.invalid';
  globalThis.fetch=async()=>({ok:false,status:503,json:async()=>({error:{message:'unavailable'}})});
  try {
    const res=response();
    await handler({method:'GET',query:{mode:'contract-guard',chain:'base',address:'0x1111111111111111111111111111111111111111'}},res);
    assert.equal(res.statusCode,502);
    assert.equal(res.body.status,'WARNING');
    assert.equal(res.body.verified,false);
    assert.equal(res.body.checks.rpc,'FAILED');
  } finally {
    globalThis.fetch=oldFetch;
    if(previous===undefined) delete process.env.BASE_RPC_URL; else process.env.BASE_RPC_URL=previous;
  }
});
