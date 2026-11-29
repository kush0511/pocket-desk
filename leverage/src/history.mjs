// Rebuilds daily leverage for the period of a multi-day Flex statement.
//
// Flex gives, per day: NLV (NAV in Base) and each held instrument's close
// (Prior Period Positions: date + price, but no quantity). Quantities are
// reconstructed backwards from the period-end Open Positions by undoing every
// later quantity change: trades, position transfers, corporate actions and
// option exercises/assignments/expirations.
import { calculateLeverage, OPTION_TYPES, underlyingOf, quoteSymbolsNeeded } from "./leverage.mjs";
import { elements, instrument, isoDate, num, navRows, openPositions } from "./flex-xml.mjs";
import { closeOn } from "./quotes.mjs";

const keyOf = (r) => r.conid || `${r.assetCategory}:${r.symbol}`;

function detailRows(rows) {
  // Prefer execution/detail rows; summary rows repeat the same quantities.
  const detail = rows.filter((r) => !r.levelOfDetail || /execution|detail|transfer/i.test(r.levelOfDetail));
  return detail.length ? detail : rows.filter((r) => !/summary/i.test(r.levelOfDetail || ""));
}

export function parseHistory(xml) {
  const nav = navRows(xml);
  const end = openPositions(xml);
  const meta = new Map(); // key → instrument fields
  const prices = new Map(); // key → Map(date → {price, fx})
  const mtm = new Map(); // key → Map(date → priorMtmPnl)
  for (const r of elements(xml, "PriorPeriodPosition")) {
    const inst = instrument(r);
    const date = isoDate(r.date || r.reportDate);
    const price = num(r.price);
    if (!date || price === null) continue;
    const k = keyOf(inst);
    if (!meta.has(k)) meta.set(k, inst);
    if (!prices.has(k)) prices.set(k, new Map());
    prices.get(k).set(date, { price, fx: inst.fxRateToBase });
    const m = num(r.priorMtmPnl);
    if (m !== null) {
      if (!mtm.has(k)) mtm.set(k, new Map());
      mtm.get(k).set(date, m);
    }
  }
  for (const p of end) meta.set(keyOf(p), { ...meta.get(keyOf(p)), ...p });

  const events = []; // {key, date, change}
  const tradeMarks = new Map(); // key → Map(date → {price, fx}) from fills
  const tradeDays = new Set();
  for (const r of detailRows(elements(xml, "Trade"))) {
    const inst = instrument(r);
    if (inst.assetCategory === "CASH") continue;
    let q = num(r.quantity);
    const date = isoDate(r.tradeDate || r.dateTime || r.reportDate);
    if (!q || !date) continue;
    if (q > 0 && /^SELL/i.test(r.buySell || "")) q = -q;
    const k = keyOf(inst);
    if (!meta.has(k)) meta.set(k, inst);
    events.push({ key: k, date, change: q, source: "trade" });
    tradeDays.add(`${k}|${date}`);
    // A position opened today has no Prior Period mark yet; its fill price stands in.
    const px = num(r.closePrice) ?? num(r.tradePrice);
    if (px !== null && px > 0) {
      if (!tradeMarks.has(k)) tradeMarks.set(k, new Map());
      tradeMarks.get(k).set(date, { price: px, fx: inst.fxRateToBase });
    }
  }
  for (const r of detailRows(elements(xml, "Transfer"))) {
    const inst = instrument(r);
    if (inst.assetCategory === "CASH") continue;
    let q = num(r.quantity);
    const date = isoDate(r.date || r.reportDate || r.dateTime);
    if (!q || !date) continue;
    if (q > 0 && /^OUT/i.test(r.direction || "")) q = -q;
    const k = keyOf(inst);
    if (!meta.has(k)) meta.set(k, inst);
    events.push({ key: k, date, change: q, source: "transfer" });
  }
  for (const r of detailRows(elements(xml, "CorporateAction"))) {
    const inst = instrument(r);
    const q = num(r.quantity);
    const date = isoDate(r.reportDate || r.dateTime);
    if (!q || !date || inst.assetCategory === "CASH") continue;
    const k = keyOf(inst);
    if (!meta.has(k)) meta.set(k, inst);
    events.push({ key: k, date, change: q, source: "corporate_action" });
  }
  // Exercises/assignments/expirations usually also appear as booked trades; only
  // use an EAE row when there's no trade for that contract on that day.
  const eae = [];
  for (const r of elements(xml, "OptionEAE")) {
    const inst = instrument(r);
    const q = num(r.quantity);
    const date = isoDate(r.date || r.reportDate);
    if (!q || !date) continue;
    const k = keyOf(inst);
    if (tradeDays.has(`${k}|${date}`)) continue;
    if (!meta.has(k)) meta.set(k, inst);
    eae.push({ key: k, date, qty: q, source: "option_eae" });
  }
  return { nav, end, meta, prices, mtm, events, eae, tradeMarks };
}

/** Quantity of every instrument at the close of each date, newest to oldest. */
export function quantitiesByDate(parsed, dates) {
  const { end, events, eae } = parsed;
  const qty = new Map(end.map((p) => [keyOf(p), p.quantity]));
  const sorted = [...dates].sort().reverse();
  const evs = [...events, ...eae].sort((a, b) => b.date.localeCompare(a.date));
  const out = new Map();
  let i = 0;
  for (const d of sorted) {
    // Undo every change that happened after d.
    while (i < evs.length && evs[i].date > d) {
      const e = evs[i++];
      const after = qty.get(e.key) || 0;
      // change = after − before; an exercise/expiry removes the position.
      const change = e.source === "option_eae" ? signedEae(parsed, e) : e.change;
      qty.set(e.key, after - change);
    }
    out.set(d, new Map([...qty].filter(([, q]) => Math.abs(q) > 1e-9)));
  }
  return out;
}

// For an exercise/assignment/expiration without a booked trade: the contract was
// held before and is gone after, so the change is −(position before). The sign of
// that position comes from its daily MTM against price moves when available,
// otherwise long is assumed (expiring long options is the common case).
function signedEae(parsed, e) {
  const q = Math.abs(e.qty);
  const m = parsed.mtm.get(e.key);
  const p = parsed.prices.get(e.key);
  let sign = Math.sign(e.qty) || 1;
  if (m && p) {
    const days = [...p.keys()].filter((d) => d <= e.date).sort();
    for (let j = days.length - 1; j > 0; j--) {
      const dp = p.get(days[j]).price - p.get(days[j - 1]).price;
      const mm = m.get(days[j]);
      if (dp && mm) {
        sign = Math.sign(mm / dp);
        break;
      }
    }
  }
  return -sign * q;
}

// Exchange holidays have a NAV row but no marks; carry the last close forward
// for up to 7 calendar days (never across a longer gap).
function lastMarkBefore(series, date) {
  if (!series) return null;
  let best = null;
  let bestDate = "";
  for (const [d, m] of series) if (d < date && d > bestDate) [best, bestDate] = [m, d];
  return best && Date.parse(date) - Date.parse(bestDate) <= 7 * 86400000 ? best : null;
}

/**
 * Daily leverage for every NAV date in the statement.
 * @param closes {SYMBOL: Map(date→close)} for option underlyings not held as stock
 */
export function buildHistory(parsed, { closes = {} } = {}) {
  const dates = parsed.nav.map((n) => n.date);
  const qtys = quantitiesByDate(parsed, dates);
  const endDate = dates[dates.length - 1];
  const endByKey = new Map(parsed.end.map((p) => [keyOf(p), p]));
  const out = [];
  for (const n of parsed.nav) {
    const held = qtys.get(n.date) || new Map();
    const positions = [];
    let missingPrice = 0;
    for (const [k, quantity] of held) {
      const inst = parsed.meta.get(k);
      if (!inst) {
        missingPrice++;
        continue;
      }
      let mark = parsed.prices.get(k)?.get(n.date) || parsed.tradeMarks?.get(k)?.get(n.date) || lastMarkBefore(parsed.prices.get(k), n.date);
      if (!mark && n.date === endDate && endByKey.has(k)) {
        const e = endByKey.get(k);
        mark = { price: e.markPrice, fx: e.fxRateToBase };
      }
      if (!mark) {
        missingPrice++;
        continue;
      }
      positions.push({ ...inst, quantity, markPrice: mark.price, positionValue: null, fxRateToBase: mark.fx ?? inst.fxRateToBase });
    }
    const quotes = {};
    for (const u of quoteSymbolsNeeded(positions)) {
      const c = closeOn(closes[u], n.date);
      if (c !== null) quotes[u] = c;
    }
    const lev = calculateLeverage(positions, n.total, { baseCurrency: n.currency, quotes, asOf: n.date });
    out.push({
      date: n.date,
      grossLeverage: missingPrice ? null : lev.grossLeverage,
      netLeverage: missingPrice ? null : lev.netLeverage,
      estimated: lev.estimated,
      unavailableReason: missingPrice ? `${missingPrice} position${missingPrice > 1 ? "s" : ""} without a price` : lev.unavailableReason,
      groups: missingPrice ? [] : lev.groups,
    });
  }
  return out;
}

/** Option underlyings across the whole period. Held stock can still be missing on
 *  some days, so closes are fetched for every option underlying. */
export function historyQuoteSymbols(parsed) {
  return [...new Set([...parsed.meta.values()].filter((m) => OPTION_TYPES.has(m.assetCategory)).map(underlyingOf))].filter(Boolean).sort();
}
