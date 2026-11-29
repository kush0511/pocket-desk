// Portfolio leverage from IBKR positions. Ported from
// personal-finances/src/investments.mjs (after its review), with one change:
// option deltas are implied from IBKR's own option marks (Black-Scholes) when
// the underlying price is known, instead of a moneyness bucket.
//
// Everything is in the account's base currency. Leverage is a ratio, so both
// sides only need to be in the same currency.
//
//   non-option E = F × qty × markPrice × fxRateToBase × M × U
//   option     E = delta × F_und × S × qty × M          (S = underlying price)
//   gross leverage = Σ|E| / NLV,  net leverage = ΣE / NLV
//
// Cash and margin debit are never exposure rows; they only enter through NLV.

// Daily-reset leveraged/inverse ETFs. SPXS is listing-aware: NYSE Arca SPXS is
// Direxion's −3× bear fund; LSE SPXS (conid 79000331) is Invesco's Irish-domiciled
// S&P 500 UCITS ETF, i.e. +1× S&P 500 like SPY.
const ETF_FACTORS = {
  SPXL: 3, UPRO: 3, TQQQ: 3, SOXL: 3,
  SPXU: -3, SQQQ: -3, SOXS: -3,
  SSO: 2, QLD: 2,
  SDS: -2, QID: -2,
};
// Same economic exposure, grouped for the per-underlying breakdown.
const EXPOSURE_GROUPS = {
  SPY: "S&P 500", VOO: "S&P 500", IVV: "S&P 500", SPLG: "S&P 500", SPXS: "S&P 500",
  CSPX: "S&P 500", VUAA: "S&P 500", VUSA: "S&P 500", SPXL: "S&P 500", UPRO: "S&P 500",
  SPXU: "S&P 500", SDS: "S&P 500", SSO: "S&P 500",
  QQQ: "Nasdaq 100", QQQM: "Nasdaq 100", TQQQ: "Nasdaq 100", SQQQ: "Nasdaq 100", QLD: "Nasdaq 100", QID: "Nasdaq 100",
  "BRK B": "Berkshire", "BRK.B": "Berkshire", BRKB: "Berkshire",
  GOOG: "Alphabet", GOOGL: "Alphabet",
};
export const OPTION_TYPES = new Set(["OPT", "FOP", "WAR", "IOPT"]);
const PERCENT_OF_PAR = new Set(["BOND", "BILL"]);
const RISK_FREE = 0.04;
const DAY_MS = 86400000;

export function etfFactor(symbol, listingExchange, conid) {
  const s = String(symbol || "").toUpperCase();
  if (s === "SPXS") {
    if (String(conid) === "79000331") return 1;
    return /^(ARCA|NYSEARCA)$/.test(listingExchange || "") ? -3 : 1;
  }
  return ETF_FACTORS[s] ?? 1;
}

export const exposureGroup = (symbol) => {
  const s = String(symbol || "").toUpperCase();
  return EXPOSURE_GROUPS[s] || s;
};

export const underlyingOf = (p) => (p.underlyingSymbol || p.symbol.split(/\s{2,}/)[0]).toUpperCase();

function normCdf(x) {
  // Abramowitz–Stegun 26.2.17, |error| < 7.5e-8
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

export function blackScholes(putCall, S, K, T, r, vol) {
  const sq = vol * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + (vol * vol) / 2) * T) / sq;
  const d2 = d1 - sq;
  const df = Math.exp(-r * T);
  if (putCall === "C") return { price: S * normCdf(d1) - K * df * normCdf(d2), delta: normCdf(d1) };
  return { price: K * df * normCdf(-d2) - S * normCdf(-d1), delta: normCdf(d1) - 1 };
}

// Delta implied by the option's market price; null if no volatility fits.
export function impliedDelta(putCall, S, K, T, price) {
  if (!(S > 0 && K > 0 && T > 0 && price > 0)) return null;
  let lo = 1e-4;
  let hi = 5;
  if (price < blackScholes(putCall, S, K, T, RISK_FREE, lo).price - 1e-6) {
    // Below the zero-volatility value: deep in the money, moves with the underlying.
    return { delta: putCall === "C" ? 1 : -1, vol: 0 };
  }
  if (price > blackScholes(putCall, S, K, T, RISK_FREE, hi).price) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (blackScholes(putCall, S, K, T, RISK_FREE, mid).price > price) hi = mid;
    else lo = mid;
  }
  const vol = (lo + hi) / 2;
  return { delta: blackScholes(putCall, S, K, T, RISK_FREE, vol).delta, vol };
}

function bucketDelta(putCall, underlying, strike) {
  const m = putCall === "C" ? underlying / strike : strike / underlying;
  const d = m >= 1.25 ? 0.95 : m >= 1.1 ? 0.8 : m >= 0.97 ? 0.55 : 0.25;
  return putCall === "P" ? -d : d;
}

function toBase(value, p, baseCurrency) {
  if (value === null || value === undefined) return null;
  if (p.fxRateToBase !== null && p.fxRateToBase !== undefined) return value * p.fxRateToBase;
  return p.currency && p.currency === baseCurrency ? value : null;
}

// Option underlyings that need an external quote (not held as stock, not zero-marked).
export function quoteSymbolsNeeded(positions) {
  const held = new Set(positions.filter((p) => !OPTION_TYPES.has(p.assetCategory)).map((p) => p.symbol.toUpperCase()));
  const live = positions.filter((p) => OPTION_TYPES.has(p.assetCategory) && p.markPrice !== 0);
  return [...new Set(live.map(underlyingOf))].filter((u) => !held.has(u));
}

/**
 * @param positions rows with quantity, markPrice, positionValue + instrument fields
 * @param nav net liquidation value in base currency
 * @param opts.quotes {UNDERLYING: close in the underlying's currency} for option underlyings not held
 * @param opts.asOf ISO date the marks are from (for option time to expiry)
 */
export function calculateLeverage(positions, nav, { baseCurrency = null, quotes = {}, asOf = null } = {}) {
  const rowsIn = positions.filter((p) => p.assetCategory !== "CASH" && p.quantity);
  const heldPrice = new Map();
  for (const p of rowsIn) {
    if (OPTION_TYPES.has(p.assetCategory)) continue;
    const px = toBase(p.markPrice, p, baseCurrency);
    if (px !== null && px > 0) heldPrice.set(p.symbol.toUpperCase(), px);
  }
  // Fallback when no underlying price exists: the tightest no-arbitrage bound
  // across calls on the same underlying (S ≤ K + C).
  const callBound = new Map();
  for (const p of rowsIn) {
    if (!OPTION_TYPES.has(p.assetCategory) || p.putCall !== "C") continue;
    const k = toBase(p.strike, p, baseCurrency);
    const c = toBase(p.markPrice, p, baseCurrency);
    if (k === null || c === null || c <= 0) continue;
    const u = underlyingOf(p);
    callBound.set(u, Math.min(callBound.get(u) ?? Infinity, k + c));
  }
  const asOfMs = asOf ? Date.parse(`${asOf}T00:00:00Z`) : Date.now();

  const rows = [];
  let unavailable = 0;
  for (const p of rowsIn) {
    const zeroMark = p.markPrice === 0 && (p.positionValue === 0 || p.positionValue === null || p.positionValue === undefined);
    if (OPTION_TYPES.has(p.assetCategory)) {
      const M = p.multiplier > 0 ? p.multiplier : 100;
      const und = underlyingOf(p);
      const F = etfFactor(und, p.underlyingListingExchange, p.underlyingConid);
      const row = { symbol: `${und} ${p.strike ?? ""}${p.putCall || ""}`.trim(), group: exposureGroup(und), kind: p.assetCategory };
      if (zeroMark) {
        rows.push({ ...row, exposure: 0, delta: 0, estimated: false });
        continue;
      }
      const optPx = toBase(p.markPrice, p, baseCurrency);
      const strike = toBase(p.strike, p, baseCurrency);
      if (optPx === null || strike === null || !p.putCall) {
        unavailable++;
        continue;
      }
      let S = heldPrice.get(und) ?? null;
      const q = quotes[und];
      if (S === null && Number.isFinite(q) && q > 0) S = toBase(q, p, baseCurrency);
      const T = p.expiry ? (Date.parse(`${p.expiry}T00:00:00Z`) - asOfMs) / (365 * DAY_MS) : null;
      let delta = S !== null && T !== null && T > 0 ? impliedDelta(p.putCall, S, strike, T, optPx)?.delta ?? null : null;
      let estimated = false;
      if (delta === null) {
        estimated = true;
        if (S === null) S = p.putCall === "C" ? callBound.get(und) ?? strike + optPx : Math.max(0.01, strike - optPx);
        delta = bucketDelta(p.putCall, S, strike);
      }
      rows.push({ ...row, exposure: delta * F * S * p.quantity * M, delta, estimated });
      continue;
    }
    const F = etfFactor(p.symbol, p.listingExchange, p.conid);
    const row = { symbol: p.symbol, group: exposureGroup(p.symbol), kind: p.assetCategory };
    if (zeroMark) {
      rows.push({ ...row, exposure: 0, estimated: false });
      continue;
    }
    const px = toBase(p.markPrice, p, baseCurrency);
    if (px === null) {
      unavailable++;
      continue;
    }
    const M = p.multiplier > 0 ? p.multiplier : 1;
    const U = PERCENT_OF_PAR.has(p.assetCategory) ? 0.01 : 1;
    rows.push({ ...row, exposure: F * p.quantity * px * M * U, estimated: false });
  }

  const net = rows.reduce((s, r) => s + r.exposure, 0);
  const gross = rows.reduce((s, r) => s + Math.abs(r.exposure), 0);
  const navOk = nav !== null && nav > 0;
  const complete = unavailable === 0;
  const groups = new Map();
  for (const r of rows) {
    if (!r.exposure) continue;
    groups.set(r.group, (groups.get(r.group) || 0) + r.exposure);
  }
  return {
    grossLeverage: navOk && complete ? gross / nav : null,
    netLeverage: navOk && complete ? net / nav : null,
    estimated: rows.some((r) => r.estimated),
    unavailableReason: !navOk ? "net liquidation ≤ 0" : !complete ? `${unavailable} position${unavailable > 1 ? "s" : ""} unpriced` : null,
    // Exposure per underlying as a fraction of NLV — ratios only, no money amounts.
    groups: navOk
      ? [...groups.entries()].map(([name, e]) => ({ name, pctNav: e / nav })).sort((a, b) => Math.abs(b.pctNav) - Math.abs(a.pctNav))
      : [],
    // Internal detail for tests and diagnostics; never stored.
    _rows: rows,
  };
}
