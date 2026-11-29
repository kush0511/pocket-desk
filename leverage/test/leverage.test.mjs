import test from "node:test";
import assert from "node:assert/strict";
import { parseStatement } from "../src/flex-xml.mjs";
import { calculateLeverage, blackScholes, impliedDelta, etfFactor } from "../src/leverage.mjs";
import { DAILY, statement, pos } from "./fixtures.mjs";

const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);

test("Black-Scholes textbook values and implied delta round trip", () => {
  const { price, delta } = blackScholes("C", 100, 100, 1, 0.04, 0.2);
  close(price, 9.925, 0.002, "call price");
  close(delta, 0.6179, 0.0005, "call delta");
  const put = blackScholes("P", 100, 100, 1, 0.04, 0.2);
  close(put.delta, delta - 1, 1e-9, "put-call delta parity");
  close(impliedDelta("C", 100, 100, 1, price).vol, 0.2, 1e-6, "implied vol");
  assert.equal(impliedDelta("C", 100, 50, 1, 49).delta, 1, "below intrinsic → delta 1");
  assert.equal(impliedDelta("C", 100, 100, 0, 5), null, "expired");
});

test("SPXS mapping is listing-aware", () => {
  assert.equal(etfFactor("SPXS", "LSEETF", "79000331"), 1, "Invesco S&P 500 UCITS (LSE)");
  assert.equal(etfFactor("SPXS", "", "79000331"), 1);
  assert.equal(etfFactor("SPXS", "ARCA", "1"), -3, "Direxion bear");
  assert.equal(etfFactor("SPXS", "", ""), 1, "unknown listing is not assumed to be the bear fund");
  assert.equal(etfFactor("TQQQ"), 3);
});

test("daily statement → exposures, leverage and groups", () => {
  const st = parseStatement(DAILY);
  assert.equal(st.asOf, "2026-01-05");
  assert.equal(st.nav, 130000);
  const lev = calculateLeverage(st.positions, st.nav, { baseCurrency: st.baseCurrency, quotes: { ABC: 100 }, asOf: st.asOf });
  const e = Object.fromEntries(lev._rows.map((r) => [r.symbol, r]));
  // Non-option rows agree with personal-finances (USD there; SGD here at 1.3).
  close(e.AAPL.exposure, 26000, 1e-6, "stock");
  close(e.TSLA.exposure, -5200, 1e-6, "short stock");
  close(e["700"].exposure, 6500, 1e-6, "HKD via fxRateToBase");
  close(e.MESH6.exposure, -32500, 1e-6, "futures multiplier, signed");
  close(e["B 03/26/26"].exposure, 12870, 1e-6, "bills percent of par");
  close(e.TQQQ.exposure, 3120, 1e-6, "3x ETF");
  close(e["ABC 100C"].delta, 0.6179, 0.002, "textbook implied delta");
  assert.equal(e["ABC 100C"].estimated, false);
  assert.ok(e["TQQQ 40C"].delta > 0.9, "deep ITM call");
  close(e["TQQQ 40C"].exposure, e["TQQQ 40C"].delta * 3 * 104 * 100, 1e-6, "3x factor on options");
  assert.ok(e["AAPL 150P"].delta < 0 && e["AAPL 150P"].exposure > 0, "short OTM put → positive exposure");
  assert.equal(e["XYZ 100C"].exposure, 0);
  assert.equal(lev._rows.length, 10, "LOT duplicate and CASH excluded");
  const gross = lev._rows.reduce((s, r) => s + Math.abs(r.exposure), 0);
  close(lev.grossLeverage, gross / 130000, 1e-12, "gross");
  assert.equal(lev.estimated, false);
  const nasdaq = lev.groups.find((g) => g.name === "Nasdaq 100");
  close(nasdaq.pctNav, (e.TQQQ.exposure + e["TQQQ 40C"].exposure) / 130000, 1e-12, "group = stock + options");
});

test("missing quote → bounded estimate, flagged", () => {
  const xml = statement([
    pos('currency="USD" fxRateToBase="1" assetCategory="OPT" symbol="SPY   290119C00600000" underlyingSymbol="SPY" multiplier="100" strike="600" expiry="20290119" putCall="C" position="1" markPrice="200" positionValue="20000"'),
    pos('currency="USD" fxRateToBase="1" assetCategory="OPT" symbol="SPY   271217C00400000" underlyingSymbol="SPY" multiplier="100" strike="400" expiry="20271217" putCall="C" position="1" markPrice="346" positionValue="34600"'),
  ], '<EquitySummaryByReportDateInBase currency="USD" reportDate="20260105" cash="0" total="100000" />');
  const st = parseStatement(xml);
  const lev = calculateLeverage(st.positions, st.nav, { baseCurrency: "USD", asOf: st.asOf });
  assert.equal(lev.estimated, true);
  const c600 = lev._rows.find((r) => r.symbol === "SPY 600C");
  close(c600.exposure, c600.delta * 746 * 100, 1e-6, "tightest call bound min(800, 746)");
});

test("unpriced position or NLV ≤ 0 → null, never understated", () => {
  const eur = pos('currency="EUR" assetCategory="STK" symbol="SAP" multiplier="1" position="10" markPrice="100" positionValue="1000"');
  const a = parseStatement(statement([eur]));
  assert.equal(calculateLeverage(a.positions, a.nav, { baseCurrency: "SGD" }).grossLeverage, null);
  const b = parseStatement(statement([], '<EquitySummaryByReportDateInBase currency="SGD" reportDate="20260105" total="-5" />'));
  const lev = calculateLeverage(b.positions, b.nav, { baseCurrency: "SGD" });
  assert.equal(lev.grossLeverage, null);
  assert.match(lev.unavailableReason, /net liquidation/);
});
