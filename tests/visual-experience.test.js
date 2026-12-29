import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('premium visual system is present exactly once', () => {
  assert.equal((html.match(/id="mv-visual-experience-v123"/g) || []).length, 1);
});

test('premium palette includes distinct mint, gold, red and blue tokens', () => {
  for (const token of ['--mv-mint:#54f0c0', '--mv-gold:#e9c77c', '--mv-red:#ff7188', '--mv-blue:#7eb8ff']) {
    assert.ok(html.includes(token), `Missing design token: ${token}`);
  }
});

test('chart receives the dedicated layered premium treatment', () => {
  assert.match(html, /\.chartbox\{position:relative!important;isolation:isolate/);
  assert.match(html, /#priceChart canvas\{filter:drop-shadow/);
});

test('mobile layout and reduced-motion accessibility are included', () => {
  assert.match(html, /@media\(max-width:640px\)/);
  assert.match(html, /prefers-reduced-motion:reduce/);
});
