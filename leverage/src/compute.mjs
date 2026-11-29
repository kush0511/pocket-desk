// Statement → leverage points. Each step is split in two so the caller can fetch
// the option-underlying closes it asks for in between.
import { parseStatement } from "./flex-xml.mjs";
import { calculateLeverage, quoteSymbolsNeeded } from "./leverage.mjs";
import { parseHistory, buildHistory, historyQuoteSymbols } from "./history.mjs";
import { closeOn } from "./quotes.mjs";

const r4 = (x) => (x === null || x === undefined ? null : Math.round(x * 1e4) / 1e4);

// Stored point: ratios only (leverage, and each underlying's exposure as a fraction of NLV).
function point(date, lev, source) {
  return {
    date,
    gross: r4(lev.grossLeverage),
    net: r4(lev.netLeverage),
    est: !!lev.estimated,
    why: lev.grossLeverage === null ? lev.unavailableReason || "unavailable" : undefined,
    groups: (lev.groups || []).map((g) => ({ name: g.name, pctNav: r4(g.pctNav) })),
    src: source,
  };
}

export function prepareDaily(xml) {
  const st = parseStatement(xml);
  if (st.nav === null) throw new Error("Daily query has no NAV in Base section");
  if (!st.hasPositionsSection) throw new Error("Daily query has no Open Positions section");
  return { st, symbols: quoteSymbolsNeeded(st.positions), from: st.asOf, to: st.asOf };
}

/** @param closes {SYMBOL: Map(date → close)} */
export function finishDaily({ st }, closes = {}) {
  const quotes = {};
  for (const [s, series] of Object.entries(closes)) {
    const c = closeOn(series, st.asOf);
    if (c !== null) quotes[s] = c;
  }
  return point(st.asOf, calculateLeverage(st.positions, st.nav, { baseCurrency: st.baseCurrency, quotes, asOf: st.asOf }), "d");
}

export function prepareHistory(xml) {
  const parsed = parseHistory(xml);
  if (!parsed.nav.length) throw new Error("History query has no NAV in Base rows");
  return { parsed, symbols: historyQuoteSymbols(parsed), from: parsed.nav[0].date, to: parsed.nav[parsed.nav.length - 1].date };
}

export function finishHistory({ parsed }, closes = {}) {
  return buildHistory(parsed, { closes }).map((d) => point(d.date, d, "h"));
}

/** Merge by date. A daily point is never replaced by a rebuilt history point. */
export function mergePoints(existing, incoming) {
  const byDate = new Map(existing.map((p) => [p.date, p]));
  for (const p of incoming) {
    const old = byDate.get(p.date);
    if (old && old.src === "d" && p.src !== "d" && old.gross !== null) continue;
    byDate.set(p.date, p);
  }
  const out = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

const minusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** Latest valid point, its 30-day change and the 1-year range, from stored points. */
export function summarize(points, key = "gross") {
  const valid = points.filter((p) => Number.isFinite(p[key]));
  if (!valid.length) return null;
  const last = valid[valid.length - 1];
  const yearAgo = minusDays(last.date, 365);
  const year = valid.filter((p) => p.date > yearAgo);
  const ref = [...valid].reverse().find((p) => p.date <= minusDays(last.date, 30));
  const vals = year.map((p) => p[key]);
  return {
    asOf: last.date,
    value: last[key],
    gross: last.gross,
    net: last.net,
    estimated: last.est,
    groups: last.groups || [],
    change30d: ref ? { from: ref.date, value: r4(last[key] - ref[key]) } : null,
    range1y: { min: Math.min(...vals), max: Math.max(...vals), from: year[0].date, days: year.length },
  };
}
