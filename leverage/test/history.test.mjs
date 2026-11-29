import test from "node:test";
import assert from "node:assert/strict";
import { parseHistory, buildHistory, quantitiesByDate, historyQuoteSymbols } from "../src/history.mjs";
import { HISTORY as XML, AAPL, ppp } from "./fixtures.mjs";

test("quantities are reconstructed backwards from period-end positions", () => {
  const parsed = parseHistory(XML);
  const q = quantitiesByDate(parsed, parsed.nav.map((n) => n.date));
  assert.deepEqual(Object.fromEntries(q.get("2026-03-02")), { 1: 15, 2: 1 });
  assert.deepEqual(Object.fromEntries(q.get("2026-02-27")), { 1: 20, 2: 1, 3: 1 }, "ORDER-level duplicate ignored; expired NKE call restored");
  assert.deepEqual(Object.fromEntries(q.get("2026-02-26")), { 1: 10, 2: 1, 3: 1 }, "SPY call bought on the 26th");
});

test("daily history uses each day's marks and quotes", () => {
  const parsed = parseHistory(XML);
  assert.deepEqual(historyQuoteSymbols(parsed), ["NKE", "SPY"]);
  const closes = {
    SPY: new Map([["2026-02-26", 675], ["2026-02-27", 680], ["2026-03-02", 690]]),
    NKE: new Map([["2026-02-26", 31.5], ["2026-02-27", 32.5]]),
  };
  const days = buildHistory(parsed, { closes });
  assert.equal(days.length, 3);
  const [d1, d2, d3] = days;
  // Day 1: 10 AAPL + NKE call + SPY call bought that day (no Prior Period mark yet → fill price 285).
  assert.ok(d1.grossLeverage !== null, "purchase day is priced from the fill");
  assert.ok(d1.groups.some((g) => g.name === "S&P 500"), "SPY call counted on its purchase day");
  assert.equal(d1.estimated, false);
  // Day 3: 15 × 210 = 3150 stock + SPY call delta × 690 × 100.
  const spy = d3.groups.find((g) => g.name === "S&P 500").pctNav * 11000;
  assert.ok(spy > 0.9 * 69000 && spy <= 69000, `deep ITM SPY call ≈ 1 × 690 × 100, got ${spy}`);
  const aapl = d3.groups.find((g) => g.name === "AAPL").pctNav * 11000;
  assert.ok(Math.abs(aapl - 3150) < 1e-6);
  assert.ok(d2.grossLeverage > 0, "day 2 priced");
});

test("a day with a held instrument but no price is reported as unavailable", () => {
  const parsed = parseHistory(XML.replace(/<PriorPeriodPosition [^>]*date="20260226" [^>]*AAPL[^>]*\/>/, "").replace(`${ppp("20260226", `${AAPL} price="200" priorMtmPnl="0"`)}`, ""));
  const days = buildHistory(parsed, { closes: { NKE: new Map([["2026-02-26", 31.5]]) } });
  assert.equal(days[0].grossLeverage, null);
  assert.match(days[0].unavailableReason, /without a price/);
});
