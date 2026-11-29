// Daily closes from Yahoo's public chart API, used only for option underlyings
// that aren't held as stock. The request carries a ticker and a date range, nothing else.
// Network calls are made by the caller (Node fetch or Scriptable Request).

const yahooSymbol = (s) => s.replace(/[ .]/g, "-");

export function closesUrl(symbol, fromIso, toIso) {
  const p1 = Math.floor(Date.parse(`${fromIso}T00:00:00Z`) / 1000) - 7 * 86400;
  const p2 = Math.floor(Date.parse(`${toIso}T00:00:00Z`) / 1000) + 2 * 86400;
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?period1=${p1}&period2=${p2}&interval=1d`;
}

/** @returns Map<ISO date, close> in the exchange's local dates */
export function parseCloses(json) {
  const r = json?.chart?.result?.[0];
  const out = new Map();
  if (!r) return out;
  const ts = r.timestamp || [];
  const closes = r.indicators?.quote?.[0]?.close || [];
  const offset = (r.meta?.gmtoffset || 0) * 1000;
  ts.forEach((t, i) => {
    if (Number.isFinite(closes[i])) out.set(new Date(t * 1000 + offset).toISOString().slice(0, 10), closes[i]);
  });
  return out;
}

// Close on `date`, or the latest close before it (holidays), within 7 days.
export function closeOn(series, date) {
  if (!series) return null;
  if (series.has(date)) return series.get(date);
  let best = null;
  let bestDate = "";
  for (const [d, v] of series) {
    if (d <= date && d > bestDate) {
      best = v;
      bestDate = d;
    }
  }
  if (!best) return null;
  return Date.parse(date) - Date.parse(bestDate) <= 7 * 86400000 ? best : null;
}
