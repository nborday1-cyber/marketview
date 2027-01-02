import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/geckoterminal/discovery.js';

function response() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test('new-pool discovery normalizes pool and token data across requested networks', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    const network = String(url).match(/networks\/([^/]+)\/new_pools/)?.[1];
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        data: [{
          attributes: {
            address: 'pool-1', name: 'TEST / SOL', dex_id: 'raydium',
            pool_created_at: '2027-01-02T10:00:00Z', reserve_in_usd: '42000',
            base_token_price_usd: '0.002', volume_usd: { h1: '12000' },
            transactions: { h1: { buys: 40, sells: 12 } },
            price_change_percentage: { h1: '8.5' }
          },
          relationships: { base_token: { data: { id: network + '_token-1' } } }
        }],
        included: [{ id: network + '_token-1', attributes: { address: 'token-1', name: 'Test', symbol: 'TEST', fdv_usd: '900000' } }]
      })
    };
  };
  try {
    const res = response();
    await handler({ method: 'GET', query: { networks: 'solana,base', limit: '20' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.candidates.length, 2);
    assert.equal(res.body.candidates[0].tokenAddress, 'token-1');
    assert.equal(res.body.candidates[0].liquidityUsd, 42000);
    assert.equal(res.body.candidates[0].txns.h1.buys, 40);
    assert.equal(res.body.candidates[0].discoveryType, 'new-pool');
    assert.equal(calls.length, 2);
    assert.equal(res.headers['Cache-Control'], 's-maxage=15, stale-while-revalidate=30');
  } finally { globalThis.fetch = originalFetch; }
});

test('new-pool discovery rejects unsupported methods and network names', async () => {
  const methodRes = response();
  await handler({ method: 'POST', query: {} }, methodRes);
  assert.equal(methodRes.statusCode, 405);
  const networkRes = response();
  await handler({ method: 'GET', query: { networks: 'not-a-chain' } }, networkRes);
  assert.equal(networkRes.statusCode, 400);
});

test('a failed chain does not discard successful network results', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).includes('/networks/eth/')) throw new Error('provider unavailable');
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        data: [{
          attributes: { address: 'pool-ok', name: 'OK / SOL', pool_created_at: '2027-01-02T10:00:00Z', reserve_in_usd: '30000', base_token_price_usd: '0.01' },
          relationships: { base_token: { data: { id: 'solana_token-ok' } } }
        }],
        included: [{ id: 'solana_token-ok', attributes: { address: 'token-ok', name: 'OK', symbol: 'OK' } }]
      })
    };
  };
  try {
    const res = response();
    await handler({ method: 'GET', query: { networks: 'solana,eth' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.partial, true);
    assert.equal(res.body.candidates.length, 1);
    assert.equal(res.body.candidates[0].tokenAddress, 'token-ok');
    assert.equal(res.body.feedStatus.solana.ok, true);
    assert.equal(res.body.feedStatus.eth.ok, false);
  } finally { globalThis.fetch = originalFetch; }
});
