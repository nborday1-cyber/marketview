import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/market/data.js";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of ["MASSIVE_API_KEY", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "ALPACA_DATA_FEED", "AI_GATEWAY_API_KEY", "MARKETVIEW_AI_MODEL"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function responseHarness() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
async function invoke(req) {
  const res = responseHarness();
  await handler(req, res);
  return res;
}
function makeBars(count = 40, lastTime = Date.now()) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i;
    return { t: new Date(lastTime - (count - 1 - i) * 60_000).toISOString(), o: close - 0.5, h: close + 1, l: close - 1, c: close, v: 1000 };
  });
}

test("rejects unsupported HTTP methods", async () => {
  const res = await invoke({ method: "DELETE", query: {} });
  assert.equal(res.statusCode, 405);
  assert.match(res.headers.allow, /GET/);
});

test("rejects invalid market-data parameters before provider access", async () => {
  const res = await invoke({ method: "GET", query: { symbol: "../SPX", timeframe: "10m", assetType: "equity" } });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Invalid symbol/);
});

test("uses a clearly labelled Yahoo fallback for index charts when Massive credentials are absent", async () => {
  delete process.env.MASSIVE_API_KEY;
  const now = Math.floor(Date.now() / 1000);
  const timestamps = Array.from({ length: 40 }, (_, i) => now - (39 - i) * 300);
  let requestedUrl = "";
  globalThis.fetch = async url => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ chart: { result: [{
      timestamp: timestamps,
      indicators: { quote: [{ open: timestamps.map(() => 100), high: timestamps.map(() => 102), low: timestamps.map(() => 99), close: timestamps.map((_, i) => 100 + i), volume: timestamps.map(() => 1000) }] },
      meta: { regularMarketPrice: 250 }
    }] } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const res = await invoke({ method: "GET", query: { symbol: "SPX", timeframe: "5m", assetType: "index" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.provider, "Yahoo Finance");
  assert.equal(res.body.assetType, "index");
  assert.equal(res.body.bars.length, 40);
  assert.match(requestedUrl, /%5EGSPC/);
  assert.match(requestedUrl, /includePrePost=true/);
  assert.equal(res.body.latestPrice, 139);
  assert.equal(res.body.regularMarketPrice, 250);
  assert.match(res.body.warning, /inte garanterad realtid/i);
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");
});

test("returns normalized fresh index candles from Massive", async () => {
  process.env.MASSIVE_API_KEY = "test-key";
  const bars = makeBars(40).map(x => ({ t: Date.parse(x.t), o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }));
  globalThis.fetch = async () => new Response(JSON.stringify({ status: "OK", results: bars }), { status: 200, headers: { "content-type": "application/json" } });
  const res = await invoke({ method: "GET", query: { symbol: "SPX", timeframe: "5m", assetType: "index" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.provider, "Massive");
  assert.equal(res.body.bars.length, 40);
  assert.equal(res.body.stale, false);
  assert.equal(res.body.latestPrice, bars.at(-1).c);
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");
});

test("does not accept an empty or malformed provider response as usable data", async () => {
  process.env.MASSIVE_API_KEY = "test-key";
  globalThis.fetch = async () => new Response(JSON.stringify({ status: "OK", results: [{ t: "bad-date", o: 1, h: 2, l: 0.5, c: 1 }] }), { status: 200, headers: { "content-type": "application/json" } });
  const res = await invoke({ method: "GET", query: { symbol: "SPX", timeframe: "5m", assetType: "index" } });
  assert.equal(res.statusCode, 502);
  assert.match(res.body.error, /Too few index bars/);
});

test("rejects unsupported POST actions", async () => {
  const res = await invoke({ method: "POST", body: { action: "place-order" } });
  assert.equal(res.statusCode, 405);
});

test("validates AI review input before calling the gateway", async () => {
  process.env.AI_GATEWAY_API_KEY = "test-key";
  process.env.MARKETVIEW_AI_MODEL = "test-model";
  const res = await invoke({ method: "POST", body: { action: "ai-review", symbol: "BTCUSD", timeframe: "1m", bars: [] } });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /för få candles/i);
});

test("returns a bounded AI review and marks it as non-cacheable", async () => {
  process.env.AI_GATEWAY_API_KEY = "test-key";
  process.env.MARKETVIEW_AI_MODEL = "test-model";
  const bars = makeBars(40).map(x => ({ time: Math.floor(Date.parse(x.t) / 1000), open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v }));
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: "Lägesbild: test. Slutsats: avvakta." } }] }), { status: 200, headers: { "content-type": "application/json" } });
  const res = await invoke({ method: "POST", body: { action: "ai-review", symbol: "BTCUSD", timeframe: "1m", bars } });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.review, /avvakta/);
  assert.equal(res.body.model, "test-model");
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");
});
