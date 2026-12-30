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

test('visual stylesheet is inside the document head, not after html', () => {
  const headEnd = html.indexOf('</head>');
  const styleStart = html.indexOf('<style id="mv-visual-experience-v123">');
  assert.ok(styleStart >= 0 && styleStart < headEnd, 'Visual CSS must load from the document head');
  assert.ok(html.indexOf('</html>') < 0 || styleStart < html.indexOf('</html>'));
});

test('desktop workspace uses full width and chart-first layout', () => {
  assert.match(html, /\.layout\{display:grid!important;grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(html, /\.workspace-pane \.chartbox\{width:100%!important;height:clamp\(600px,72vh,900px\)!important/);
  assert.match(html, /\.layout>\.main\{width:100%!important/);
});

test('mobile navigation remains horizontally scrollable and chart fits viewport', () => {
  assert.match(html, /@media\(max-width:760px\)\{\.layout\{display:flex!important/);
  assert.match(html, /\.workspace-tabs\{display:flex!important;overflow-x:auto!important/);
  assert.match(html, /height:clamp\(380px,58svh,560px\)!important/);
});

test('historical chart exposes 1Y, 5Y, 10Y and MAX ranges with daily, weekly and monthly candles', () => {
  for (const range of ['1y','5y','10y','max']) assert.match(html, new RegExp('data-history="'+range+'"'));
  for (const interval of ['1d','1wk','1mo']) assert.match(html, new RegExp('value="'+interval+'"'));
  assert.match(html, /var mvHistoryPreset='max'/);
  assert.match(html, /if\(r==='1d'\)return mvHistoryPreset/);
  assert.match(html, /candles=raw\.slice\(newRange==='1d'\?-12000:-500\)/);
});
test('historical chart keeps full history while limiting expensive overlays to a recent window', () => {
  assert.match(html, /renderStart=Math\.max\(0,d\.length-1800\)/);
  assert.match(html, /mvHistoryGranularity/);
});
