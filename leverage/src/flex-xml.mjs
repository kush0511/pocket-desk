// Minimal parser for IBKR Flex XML. Flex rows are flat, attribute-only elements,
// so a regex walk is enough and runs unchanged in Node and Scriptable.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === "#") return String.fromCharCode(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()];
  });

export function elements(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b([^>]*?)\\/?>`, "g");
  let m;
  while ((m = re.exec(xml))) {
    const attrs = {};
    const attrRe = /([A-Za-z_][\w.-]*)="([^"]*)"/g;
    let a;
    while ((a = attrRe.exec(m[1]))) attrs[a[1]] = decode(a[2]);
    out.push(attrs);
  }
  return out;
}

export function textOf(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? decode(m[1].trim()) : null;
}

export function num(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function isoDate(v) {
  const s = String(v || "").replace(/[^0-9]/g, "").slice(0, 8);
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
}

const upper = (v) => String(v || "").trim().toUpperCase();

// Instrument fields shared by OpenPosition, PriorPeriodPosition, Trade, etc.
export function instrument(r) {
  return {
    conid: r.conid ? String(r.conid) : null,
    symbol: String(r.symbol || r.description || "").trim(),
    assetCategory: upper(r.assetCategory) || "STK",
    currency: upper(r.currency),
    fxRateToBase: num(r.fxRateToBase),
    listingExchange: upper(r.listingExchange),
    multiplier: num(r.multiplier),
    strike: num(r.strike),
    expiry: isoDate(r.expiry),
    putCall: /^[CP]$/i.test(r.putCall || "") ? r.putCall.toUpperCase() : null,
    underlyingSymbol: String(r.underlyingSymbol || "").trim(),
    underlyingConid: r.underlyingConid ? String(r.underlyingConid) : null,
    underlyingListingExchange: upper(r.underlyingListingExchange),
  };
}

export function navRows(xml) {
  return elements(xml, "EquitySummaryByReportDateInBase")
    .map((r) => ({ date: isoDate(r.reportDate), total: num(r.total), cash: num(r.cash), currency: upper(r.currency) || null }))
    .filter((r) => r.date && r.total !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function summaryOnly(rows) {
  const summary = rows.filter((r) => !r.levelOfDetail || /summary/i.test(r.levelOfDetail));
  return summary.length ? summary : rows;
}

export function openPositions(xml) {
  return summaryOnly(elements(xml, "OpenPosition"))
    .map((r) => ({ ...instrument(r), quantity: num(r.position ?? r.quantity), markPrice: num(r.markPrice), positionValue: num(r.positionValue), reportDate: isoDate(r.reportDate) }))
    .filter((p) => p.symbol && p.quantity !== null && p.quantity !== 0);
}

// One end-of-day statement (the daily query).
export function parseStatement(xml) {
  const nav = navRows(xml);
  const last = nav[nav.length - 1] || null;
  const positions = openPositions(xml);
  const stmt = elements(xml, "FlexStatement")[0] || {};
  return {
    asOf: last?.date || positions.map((p) => p.reportDate).filter(Boolean).sort().pop() || isoDate(stmt.toDate),
    baseCurrency: last?.currency || null,
    nav: last?.total ?? null,
    cash: last?.cash ?? null,
    hasPositionsSection: /<OpenPositions\b/.test(xml),
    positions,
  };
}
