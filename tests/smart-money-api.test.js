import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../api/smart-money.js', import.meta.url), 'utf8');

test('AI providers have bounded request times so a stalled model cannot hang the API forever', () => {
  assert.equal((source.match(/AbortSignal\.timeout\(90000\)/g) || []).length, 3);
});

test('smart-money free-plan calls are serialized without delaying the first provider request', () => {
  assert.ok(source.includes('if(i>0)await new Promise(resolve=>setTimeout(resolve,1100));'));
  assert.ok(!source.includes('if(i>0||true)'));
});

test('free smart-money response clearly discloses that wallet rankings are not global PnL verification', () => {
  assert.ok(source.includes('Detta är inte en global top-100-ranking'));
  assert.ok(source.includes('ersätter inte full wallet-PnL-verifiering'));
});
