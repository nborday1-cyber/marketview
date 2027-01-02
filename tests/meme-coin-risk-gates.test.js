import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('meme coin engine hard-blocks thin liquidity, fresh pairs, sell pressure and extreme moves', () => {
  for (const rule of [
    "liq<25000",
    "age!==null&&age<.25",
    "s>b*1.5",
    "c5>40",
    "v1/liq>10",
    "x.fdv/liq>100"
  ]) assert.ok(source.includes(rule), 'missing meme coin risk rule: ' + rule);
  assert.ok(source.includes("const mvTradePriority=blocked?0"));
});

test('meme coin discovery never treats market-data screening as contract verification or execution approval', () => {
  assert.ok(source.includes("mvContractSafety:'UNVERIFIED'"));
  assert.ok(source.includes("mvExecutionEligible:false"));
  assert.ok(source.includes("kontrakt ej verifierat"));
  assert.ok(source.includes("'RISKSTOPP'"));
});

test('meme coin forward-test candidates require at least 15 minutes of pair history and no market risk block', () => {
  assert.ok(source.includes("age>=.25&&age<=48&&!blocked"));
});

test('Contract Guard UI exposes manual chain checks and keeps tokens unverified', () => {
  assert.ok(source.includes('data-mv-contract-check'));
  assert.ok(source.includes("'/api/smart-money?mode=contract-guard&chain='"));
  assert.ok(source.includes("verifierad: NEJ"));
  assert.ok(source.includes("mvContractGuardResult"));
});
