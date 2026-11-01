// Deterministic standalone Scriptable quote tests; no network or iOS required.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = readFileSync(new URL('../public/scriptable/spx-valuation-widget.js', import.meta.url), 'utf8')
  .replace(/await run\(\);\s*$/, 'return {validQuote,parseQuote,snapshotRows,summarize,loadQuote,quoteCaption};');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const NOW = Date.parse('2026-11-01T13:00:00Z'); // Sunday, latest session is Friday.
const TIME = Date.parse('2026-10-30T20:47:43Z');
const meta = { symbol: '^GSPC', instrumentType: 'INDEX', regularMarketTime: TIME / 1000,
  regularMarketPrice: 7580.07, chartPreviousClose: 7720.39 };
const payload = (value = meta) => ({ chart: { result: [{ meta: value }], error: null } });
const rows = [{ date: '2026-10-29', spx: 7720.39, eps: 412.91, pe: 18.70 }];

async function runtime() {
  const files = new Map();
  const state = { calls: 0, failure: false, payload: payload(), now: NOW };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const fm = { cacheDirectory: () => '/cache', joinPath: (a, b) => a + '/' + b,
    readString: (p) => files.get(p), writeString: (p, s) => files.set(p, s) };
  class Request {
    async loadJSON() { state.calls++; if (state.failure) throw new Error('Offline'); return structuredClone(state.payload); }
  }
  const api = await new AsyncFunction('Color', 'FileManager', 'Request', 'Date', source)(
    function Color() {}, { local: () => fm }, Request, Clock);
  return { api, files, state };
}

test('Weekend quote uses actual market timestamp and preserves EPS/history', async () => {
  const { api } = await runtime();
  const quote = api.parseQuote(payload());
  assert.equal(quote.time, TIME);
  const original = structuredClone(rows);
  const s = api.summarize(rows, 20, { quote });
  assert.equal(s.latest.pe, 7580.07 / 412.91);
  assert.equal(s.latest.date, '2026-10-29');
  assert.equal(s.targetLevel, 412.91 * 20);
  assert.deepEqual(rows, original);
  assert.equal(s.year[0].spx, 7720.39);
  assert.match(api.quoteCaption(s), /Yahoo 30 Oct 20:47Z/);
  assert.equal(s.quoteWarning, true); // An aged quote never earns a fresh status dot.
  assert.equal(s.dayChange, (7580.07 / 7720.39 - 1) * 100);
});

test('Wrong instrument, malformed, old, or future quote is rejected', async () => {
  const { api } = await runtime();
  for (const change of [
    { symbol: 'SPY' }, { instrumentType: 'ETF' }, { regularMarketPrice: 0 },
    { regularMarketPrice: '7580' }, { regularMarketPrice: NaN },
    { regularMarketTime: '1793393263' }, { regularMarketTime: null },
    { regularMarketTime: NOW / 1000 + 61 }, { regularMarketTime: NOW / 1000 - 8 * 86400 },
  ]) assert.throws(() => api.parseQuote(payload({ ...meta, ...change })));
  for (const bad of [null, {}, { chart: { error: { code: 'Bad' }, result: [{ meta }] } }]) {
    assert.throws(() => api.parseQuote(bad));
  }
});

test('Missing or older-than-snapshot quote falls back without changing P/E', async () => {
  const { api } = await runtime();
  assert.equal(api.summarize(rows, 20).latest.pe, rows[0].pe);
  const s = api.summarize([{ ...rows[0], date: '2026-10-31' }], 20, { quote: api.parseQuote(payload()) });
  assert.equal(s.quote, null);
  assert.match(api.quoteCaption(s), /Snapshot 31 Oct/);
  assert.equal(s.quoteWarning, true);
});

test('Ten-minute cache expires independently and provider failure is labelled', async () => {
  const { api, state, files } = await runtime();
  assert.equal((await api.loadQuote()).cached, false);
  state.now += 9 * 60000;
  assert.equal((await api.loadQuote()).cached, true);
  assert.equal(state.calls, 1);
  state.now += 60000;
  state.failure = true;
  const fallback = await api.loadQuote();
  assert.equal(state.calls, 2);
  assert.equal(fallback.offline, true);
  assert.equal(fallback.cached, true);
  assert.match(api.quoteCaption(api.summarize(rows, 20, fallback)), /Cached/);
  state.now += 8 * 86400000;
  assert.equal((await api.loadQuote()).quote, null);
  files.set('/cache/spx-valuation-quote-v1.json', '{bad json');
  assert.equal((await api.loadQuote()).quote, null);
});

test('Malformed online quote cannot overwrite valid cached provider data', async () => {
  const { api, state, files } = await runtime();
  await api.loadQuote();
  const original = files.get('/cache/spx-valuation-quote-v1.json');
  state.now += 11 * 60000;
  state.payload = payload({ ...meta, symbol: 'SPY' });
  const result = await api.loadQuote();
  assert.equal(result.offline, true);
  assert.equal(result.quote.price, 7580.07);
  assert.equal(files.get('/cache/spx-valuation-quote-v1.json'), original);
});

test('Snapshot validation rejects bad calendar dates and invalid EPS', async () => {
  const { api } = await runtime();
  assert.throws(() => api.snapshotRows([{ ...rows[0], date: '2026-02-30' }]));
  assert.throws(() => api.snapshotRows([{ ...rows[0], eps: 0 }]));
  assert.throws(() => api.snapshotRows([{ ...rows[0], date: '2026-08-01' }]));
  assert.deepEqual(api.snapshotRows(rows), rows);
});
