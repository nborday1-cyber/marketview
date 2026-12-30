import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../api/smart-money.js', import.meta.url), 'utf8');

test('all AI providers have bounded request timeouts', () => {
  const timeoutCount = (source.match(/signal: AbortSignal\.timeout\(90000\)/g) || []).length;
  assert.equal(timeoutCount, 3, 'Ollama, Gemini and OpenAI requests must all have a 90-second timeout');
});

test('local Ollama is restricted to loopback addresses', () => {
  assert.ok(source.includes('(localhost|127\\\\.0\\\\.0\\\\.1)'), 'Ollama URL allowlist must only include loopback hosts');
  assert.match(source, /Local Ollama must use http:\/\/127\.0\.0\.1:11434/);
});

test('AI context and conversation inputs are bounded', () => {
  assert.match(source, /const MAX_MESSAGES = 12/);
  assert.match(source, /const MAX_CONTEXT_CHARS = 14000/);
  assert.match(source, /slice\(0, 2500\)/);
});

test('AI prompt explicitly prohibits invented market data and probabilities', () => {
  assert.match(source, /Never invent prices, candles, news, fundamentals, sentiment/);
  assert.match(source, /Never convert a technical score into a probability/);
});
