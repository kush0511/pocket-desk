// Pocket Desk / NIGHT SHIFT — a personal instrument panel for Scriptable.
// https://kush0511.github.io/pocket-desk/
// Run once inside Scriptable for previews and private, on-device setup.
// Large: finance instruments, transit ticket, air signal. Medium: markets | local | sora,air.
// Small: sora | spx | train | air. Default: sora.
// iOS controls refresh timing; this script cannot guarantee live updates.
// Air quality: CAMS model via Open-Meteo, US AQI (not Singapore PSI).
// Train: SG Last Train Home planning model, never a live ETA or service guarantee.

// Shown in the widget corner and the tap probe, so you can tell which build iOS is running.
const PD_BUILD = 'B7';
const PD = {
  version: 1,
  site: 'https://kush0511.github.io/pocket-desk/',
  soraSite: 'https://kush0511.github.io/sora-rates/',
  soraData: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSetwT6jWgq4H6LPeIp3hB_hgo4HdF1P1Q7pu0JYlaUqXnzxbonDFpA_Myndbv3ewsbFOyGhW6kxLro/pub?output=csv',
  spxSite: 'https://kush0511.github.io/spy-valuation-bands/',
  spxQuote: 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1m&range=1d',
  spxData: 'https://raw.githubusercontent.com/kush0511/spy-valuation-bands/main/src/data/valuation-data.json',
  trainSite: 'https://kush0511.github.io/sg-last-train-home/',
  trainData: 'https://raw.githubusercontent.com/kush0511/sg-last-train-home/main/',
  stationsData: 'https://kush0511.github.io/pocket-desk/data/sg-station-coordinates.json',
  airSite: 'https://open-meteo.com/en/docs/air-quality-api',
  weatherData: 'https://api-open.data.gov.sg/v2/real-time/api/twenty-four-hr-forecast',
  weatherSite: 'https://www.nea.gov.sg/weather',
  courtsSite: 'https://courts.kushlu.com/',
  seerrSite: 'https://seerr.kushlu.com/',
  // Fixed approximate Singapore centre, not a home address or national boundary.
  // Great-circle distances are computed entirely on-device; no country lookup.
  singaporeReference: { latitude: 1.3521, longitude: 103.8198 },
  travelThresholdKm: 75,
  homeMrtRadiusKm: 0.8,
  hour: 3600000,
  day: 86400000,
};
const COLORS = {
  background: '09141F', panel: '172039', panelBorder: '30405A',
  text: 'F5F6EF', muted: 'B7C2D5', faint: '93A5BF',
  sora: 'C5F277', spx: 'A4CFFF', train: 'FFB45B', air: '82E8CB',
  warning: 'FFD28D', bad: 'FF8898', ticketInk: '281D16', ticketMuted: '5E3C22',
  m1: 'B7AAEF', m3: '6DA9DD',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fm = FileManager.local();
const root = fm.joinPath(fm.documentsDirectory(), 'pocket-desk');
if (!fm.fileExists(root)) fm.createDirectory(root, true);
const settingsPath = fm.joinPath(root, 'settings.json');
const now = () => Date.now();
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
function validIso(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const color = (hex) => new Color(hex);
const age = (time) => Math.max(0, now() - time);
const isoAge = (date) => (now() - Date.parse(date + 'T00:00:00Z')) / PD.day;
function shortDate(iso) {
  if (!validIso(iso)) return 'Date unavailable';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ' ' + String(y).slice(-2) : ''}`;
}
function localDate(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function clockText(timestamp, zone) {
  const d = new Date(timestamp);
  if (!Number.isFinite(d.getTime())) return '—';
  if (zone === 'SG') return new Date(timestamp + 8 * PD.hour).toISOString().slice(11, 16);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function elapsed(timestamp) {
  const minutes = Math.floor(age(timestamp) / 60000);
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
}
function readJson(path) {
  try { return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : null; } catch { return null; }
}
function saveJson(path, value) {
  // Storage failure must not suppress otherwise valid live data.
  try { fm.writeString(path, JSON.stringify(value)); } catch { /* best effort */ }
}
function validLocation(v) {
  return v && finite(v.latitude) && finite(v.longitude) && Math.abs(v.latitude) <= 90 && Math.abs(v.longitude) <= 180 && finite(v.checkedAt) && v.checkedAt > 0 && v.checkedAt <= now() + 60000;
}
function readSettings() {
  const s = readJson(settingsPath) || {};
  return {
    destination: typeof s.destination === 'string' ? s.destination : 'lakeside',
    origin: typeof s.origin === 'string' ? s.origin : '',
    autoLocation: s.autoLocation === true,
    airConsent: s.airConsent === true,
    airMode: s.airMode === 'manual' ? 'manual' : 'auto',
    location: validLocation(s.location) ? s.location : null,
    airLocation: validLocation(s.airLocation) ? s.airLocation : null,
    buffer: Number.isInteger(s.buffer) && s.buffer >= 0 && s.buffer <= 15 ? s.buffer : 3,
  };
}
function saveSettings(s) { saveJson(settingsPath, s); }
async function requestJson(url) {
  const request = new Request(url);
  request.timeoutInterval = 8;
  const value = await request.loadJSON();
  if (request.response && (request.response.statusCode < 200 || request.response.statusCode >= 300)) throw new Error('Source unavailable');
  return value;
}
async function cached(key, ttl, maximumAge, load, validate) {
  const path = fm.joinPath(root, key + '.json');
  const saved = readJson(path);
  let usable = false;
  try { usable = saved && finite(saved.fetchedAt) && saved.fetchedAt <= now() + 60000 && age(saved.fetchedAt) <= maximumAge && validate(saved.value); } catch { /* discard a malformed cache and still try online */ }
  if (usable && age(saved.fetchedAt) < ttl) return { value: saved.value, fetchedAt: saved.fetchedAt, offline: false };
  try {
    const value = await load();
    if (!validate(value)) throw new Error('Invalid source data');
    const result = { value, fetchedAt: now(), offline: false };
    saveJson(path, result);
    return result;
  } catch {
    if (usable) return { value: saved.value, fetchedAt: saved.fetchedAt, offline: true };
    throw new Error('No recent data available');
  }
}
function splitCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === ',' || c === '\n')) { row.push(cell); cell = ''; if (c === '\n') { rows.push(row); row = []; } }
    else if (c !== '\r') cell += c;
  }
  row.push(cell); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function parseSora(text) {
  const result = [];
  for (const cells of splitCsv(text).slice(1)) {
    const match = (cells[0] || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) continue;
    const date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    const values = cells.slice(1, 4).map((x) => x.trim() === '' ? NaN : Number(x.trim().replace(/%$/, '')));
    if (validIso(date) && values.length === 3 && values.every((x) => finite(x) && x > -100 && x < 100)) result.push({ date, sora: values[0], m1: values[1], m3: values[2] });
  }
  return [...new Map(result.map((r) => [r.date, r])).values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
}
function validRateRows(rows) {
  return Array.isArray(rows) && rows.length > 0 && rows.every((r) => r && validIso(r.date) && [r.sora, r.m1, r.m3].every(finite));
}
function validSpxRows(rows) {
  return Array.isArray(rows) && rows.length > 0 && rows.every((r) => r && validIso(r.date) && [r.spx, r.eps, r.pe].every((v) => finite(v) && v > 0) && Math.abs(r.spx / r.eps - r.pe) < 0.05);
}
async function loadSora() {
  return cached('sora-v1', 3 * PD.hour, 14 * PD.day, async () => {
    const req = new Request(PD.soraData); req.timeoutInterval = 8;
    return parseSora(await req.loadString());
  }, validRateRows);
}
async function loadSpx() {
  return cached('spx-v1', 3 * PD.hour, 14 * PD.day, async () => {
    const json = await requestJson(PD.spxData);
    if (!Array.isArray(json.rows)) throw new Error('Invalid snapshot');
    return json.rows.filter((r) => validSpxRows([r])).sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
  }, validSpxRows);
}
// Yahoo's public chart feed is unofficial: always retain a dated snapshot fallback.
// SPX index prices and index EPS have matching units; SPY ETF prices do not.
function validSpxQuote(q) {
  return q && q.symbol === '^GSPC' && q.instrumentType === 'INDEX' && finite(q.price) && q.price > 0
    && finite(q.time) && q.time > 0 && q.time <= now() + 60000 && age(q.time) <= 7 * PD.day;
}
function parseSpxQuote(json) {
  if (json?.chart?.error) throw new Error('Quote provider error');
  const m = json?.chart?.result?.[0]?.meta;
  if (!finite(m?.regularMarketTime)) throw new Error('Missing quote time');
  const q = { symbol: m?.symbol, instrumentType: m?.instrumentType, price: m?.regularMarketPrice, time: m?.regularMarketTime * 1000 };
  if (!validSpxQuote(q)) throw new Error('Invalid index quote');
  return q;
}
async function loadSpxQuote() {
  return cached('spx-quote-v1', 10 * 60000, 7 * PD.day, async () => {
    const request = new Request(PD.spxQuote); request.timeoutInterval = 8;
    request.headers = { 'User-Agent': 'Mozilla/5.0' };
    const json = await request.loadJSON();
    if (request.response && (request.response.statusCode < 200 || request.response.statusCode >= 300)) throw new Error('Quote unavailable');
    return parseSpxQuote(json);
  }, validSpxQuote);
}
function quoteStamp(time) {
  const iso = new Date(time).toISOString();
  return `${shortDate(iso.slice(0, 10))} ${iso.slice(11, 16)}Z`;
}
function validTrainData(d) {
  if (!d || !validIso(d.date) || !Array.isArray(d.stations) || !Array.isArray(d.patterns) || !Array.isArray(d.rules) || !d.holidays || !Array.isArray(d.adjustments)) return false;
  if (!d.stations.length || !d.patterns.length || !d.published) return false;
  return d.stations.every((s) => typeof s.id === 'string' && typeof s.name === 'string' && Array.isArray(s.codes)) &&
    d.patterns.every((p) => typeof p.id === 'string' && Array.isArray(p.stops) && Array.isArray(p.segmentMinutes) && p.segmentMinutes.every((v) => finite(v) && v >= 0) && finite(p.lateHeadwayMinutes) && p.lateHeadwayMinutes > 0);
}
async function loadTrainData() {
  return cached('train-v1', PD.day, 30 * PD.day, async () => {
    const index = await requestJson(PD.trainData + 'data/index.json');
    if (index.schemaVersion !== 1 || !/^\d{4}\.\d{2}\.\d{2}$/.test(index.datasetVersion)) throw new Error('Invalid timetable index');
    const suffix = '.v' + index.datasetVersion + '.json';
    const [network, timetable, transfers, holidays] = await Promise.all([
      requestJson(PD.trainData + 'data/network' + suffix), requestJson(PD.trainData + 'data/timetables' + suffix),
      requestJson(PD.trainData + 'data/transfers' + suffix), requestJson(PD.trainData + 'src/data/public-holidays.json'),
    ]);
    for (const entry of [network, timetable, transfers]) {
      if (entry.schemaVersion !== 1 || entry.datasetVersion !== index.datasetVersion || !entry.payload) throw new Error('Mismatched timetable data');
    }
    return { date: network.networkAsOf, stations: network.payload.stations, patterns: timetable.payload.patterns,
      published: timetable.payload.publishedLastDepartures, adjustments: timetable.payload.adjustments,
      rules: transfers.payload.rules, holidays: holidays.holidays };
  }, validTrainData);
}
function validStations(data) {
  return data && data.schemaVersion === 1 && Array.isArray(data.stations) && data.stations.length > 0 && data.stations.every((s) =>
    typeof s.id === 'string' && finite(s.latitude) && finite(s.longitude) && s.latitude >= 1.1 && s.latitude <= 1.6 && s.longitude >= 103.5 && s.longitude <= 104.1);
}
async function loadStations() {
  return cached('stations-v1', 7 * PD.day, 90 * PD.day, () => requestJson(PD.stationsData), validStations);
}
function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
function nearestStation(location, stations, network) {
  const activeMrt = new Set(network.filter((s) => s.codes.some((code) => /^(NS|EW|CG|NE|CC|DT|TE)\d+$/.test(code))).map((s) => s.id));
  const ranked = stations.filter((s) => activeMrt.has(s.id)).map((s) => {
    const points = Array.isArray(s.exits) && s.exits.length ? s.exits.filter((e) => finite(e.latitude) && finite(e.longitude)) : [s];
    return { station: s, distance: Math.min(...(points.length ? points : [s]).map((p) => distanceKm(location, p))) };
  }).sort((a, b) => a.distance - b.distance);
  return ranked[0] || null;
}
async function currentLocation(settings) {
  if (!settings.autoLocation) return { value: null, cached: false };
  let timer;
  try {
    Location.setAccuracyToHundredMeters();
    const location = await Promise.race([
      Location.current(),
      new Promise((_, reject) => { timer = Timer.schedule(config.runsInWidget ? 4000 : 15000, false, () => reject(new Error('Location timed out'))); }),
    ]);
    const value = { latitude: location.latitude, longitude: location.longitude, checkedAt: now() };
    if (!validLocation(value) || (finite(location.horizontalAccuracy) && (location.horizontalAccuracy < 0 || location.horizontalAccuracy > 1500))) throw new Error('Location is imprecise');
    settings.location = value; saveSettings(settings);
    return { value, cached: false };
  } catch {
    // Old location must never masquerade as the user's current position.
    return { value: settings.location && age(settings.location.checkedAt) <= 6 * PD.hour ? settings.location : null, cached: true };
  } finally { if (timer) timer.invalidate(); }
}
async function loadAir(settings, locationResult) {
  if (!settings.airConsent) return null;
  const location = settings.airMode === 'manual' ? settings.airLocation : locationResult.value;
  if (!location) throw new Error('Location unavailable');
  const latitude = Number(location.latitude.toFixed(2)), longitude = Number(location.longitude.toFixed(2));
  const key = `air-v1-${latitude}-${longitude}`;
  const result = await cached(key, 30 * 60000, 6 * PD.hour, async () => {
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=us_aqi,pm2_5&timezone=auto&timeformat=unixtime`;
    const json = await requestJson(url), c = json.current;
    if (!c) throw new Error('No air model output');
    return { aqi: c.us_aqi, pm25: c.pm2_5, time: c.time * 1000 };
  }, (d) => d && finite(d.aqi) && d.aqi >= 0 && d.aqi <= 1000 && finite(d.time) && age(d.time) <= 6 * PD.hour && d.time <= now() + PD.hour);
  return { ...result, manual: settings.airMode === 'manual', locationAt: location.checkedAt, locationCached: locationResult.cached };
}
function singaporeServiceDate(timestamp = now()) {
  const singapore = new Date(timestamp + 8 * PD.hour);
  if (singapore.getUTCHours() < 4) singapore.setUTCDate(singapore.getUTCDate() - 1);
  return singapore.toISOString().slice(0, 10);
}
function resolveStation(input, stations) {
  const text = String(input || '').trim().toLowerCase();
  return stations.find((s) => s.id === text || s.name.toLowerCase() === text || s.codes.some((c) => c.toLowerCase() === text));
}
function setupUrl(section = '') {
  return 'scriptable:///run?scriptName=' + encodeURIComponent(Script.name()) + (section ? '&setup=' + encodeURIComponent(section) : '');
}
function runUrl(params) {
  return 'scriptable:///run?scriptName=' + encodeURIComponent(Script.name()) + '&' + params;
}
function mapsUrl(station = 'Lakeside') {
  return 'https://maps.apple.com/?daddr=' + encodeURIComponent(station + ' MRT Station, Singapore') + '&dirflg=r';
}
// NEA 24-hour forecast: three periods x five regions, mapped to four pixel sprites.
const WEATHER_REGIONS = ['north', 'east', 'central', 'west', 'south'];
function weatherKind(code, text) {
  const t = `${code || ''} ${text || ''}`.toLowerCase();
  if (/thunder|\b(tl|ht|hg|ts)\b/.test(t)) return 'thunder';
  if (/rain|shower|drizzle|\b(lr|ra|hr|dr|sh|ls|ps|hs)\b/.test(t)) return 'rain';
  if (/fair|sunny|partly|\b(fa|fn|fw|su|pc|pn|wf)\b/.test(t)) return /night|\b(fn|pn)\b/.test(t) ? 'partlyNight' : 'partly';
  return 'cloud';
}
function validWeather(w) {
  return w && Array.isArray(w.periods) && w.periods.length >= 1 && w.periods.length <= 4 &&
    w.periods.every((p) => finite(p.start) && WEATHER_REGIONS.every((r) => typeof p.regions?.[r] === 'string')) &&
    (w.low == null || finite(w.low)) && (w.high == null || finite(w.high));
}
function parseWeather(json) {
  const record = json?.data?.records?.[0];
  if (!record || !Array.isArray(record.periods)) throw new Error('Forecast unavailable');
  const value = {
    low: record.general?.temperature?.low, high: record.general?.temperature?.high,
    periods: record.periods.slice(0, 3).map((p) => ({
      start: Date.parse(p.timePeriod?.start), label: p.timePeriod?.text || '',
      regions: Object.fromEntries(WEATHER_REGIONS.map((r) => [r, weatherKind(p.regions?.[r]?.code, p.regions?.[r]?.text)])),
    })),
  };
  if (!validWeather(value)) throw new Error('Malformed forecast');
  return value;
}
async function loadWeather() {
  return cached('weather-v1', 30 * 60000, 26 * PD.hour, async () => parseWeather(await requestJson(PD.weatherData)), validWeather);
}
// Approximate NEA forecast regions from coordinates (Lakeside → west, Tampines → east).
function weatherRegion(location) {
  if (!location || !finite(location.latitude) || !finite(location.longitude)) return null;
  const { latitude: lat, longitude: lon } = location;
  if (lat < 1.15 || lat > 1.5 || lon < 103.55 || lon > 104.1) return null;
  if (lon < 103.78) return 'west';
  if (lon > 103.9) return 'east';
  if (lat > 1.39) return 'north';
  if (lat < 1.3) return 'south';
  return 'central';
}
function periodShort(period) {
  const hour = Number(new Date(period.start + 8 * PD.hour).toISOString().slice(11, 13));
  return hour >= 18 || hour < 6 ? 'NIGHT' : hour < 12 ? 'MORN' : 'AFT';
}
// Portfolio leverage: computed on this phone from IBKR Flex Queries by the
// pocket-desk-leverage module (same Scriptable folder). Only ratios are stored.
async function leverageCard() {
  const base = { key: 'leverage', url: setupUrl('leverage') };
  try {
    const lev = importModule('pocket-desk-leverage').createLeverage();
    const out = await lev.load({ polls: config.runsInWidget ? 3 : 10 });
    if (out.setup) return { ...base, unavailable: true, setup: true };
    const s = out.summary;
    if (!s) return { ...base, unavailable: true, pending: out.pending };
    return { ...base, value: { gross: s.gross, asOf: s.asOf, estimated: s.estimated, min: s.range1y.min, max: s.range1y.max, days: s.range1y.days },
      warning: isoAge(s.asOf) > 4 || !!out.lastError };
  } catch { return { ...base, unavailable: true }; }
}
async function setupLeverage() {
  try { await importModule('pocket-desk-leverage').createLeverage().setup(); }
  catch (e) { await alertMessage('Leverage module missing', 'In Scriptable, add a script named pocket-desk-leverage with the leverage module from the Pocket Desk site. ' + String(e && e.message || e)); }
}
async function weatherCard(locationResult) {
  try {
    const result = await loadWeather();
    return { key: 'weather', url: PD.weatherSite, value: result.value, offline: result.offline,
      region: weatherRegion(locationResult?.value) };
  } catch { return { key: 'weather', url: PD.weatherSite, unavailable: true, region: weatherRegion(locationResult?.value) }; }
}
// Service-day minutes (may exceed 24:00) to a 24-hour SGT clock string.
function minuteText(minutes) {
  const minute = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
function emptyCard(key, title, message, detail, url) {
  return { key, title, metric: '—', label: message, detail, foot: 'Tap to open', url: url || setupUrl(key), warning: true, unavailable: true };
}
function sourceFoot(date, offline, threshold = 4) {
  return `${shortDate(date)}${isoAge(date) > threshold ? ' · old' : ''}${offline ? ' · cached' : ''}`;
}
async function soraCard() {
  try {
    const result = await loadSora(), rows = result.value, last = rows[rows.length - 1];
    if (isoAge(last.date) > 30 || isoAge(last.date) < -1) throw new Error('Old rates');
    return { key: 'sora', title: 'SORA', metric: last.sora.toFixed(4), unit: '%', label: 'Overnight',
      detail: `1M ${last.m1.toFixed(3)}% · 3M ${last.m3.toFixed(3)}%`, foot: sourceFoot(last.date, result.offline),
      warning: result.offline || isoAge(last.date) > 4, url: PD.soraSite, value: last.sora,
      series: rows.map((r) => ({ date: r.date, value: r.sora, m1: r.m1, m3: r.m3 })),
      delta: rows.length > 1 ? (last.sora - rows[rows.length - 2].sora) * 100 : null };
  } catch { return emptyCard('sora', 'SORA', 'Rates unavailable', 'Open the rates dashboard', PD.soraSite); }
}
async function spxCard() {
  try {
    const result = await loadSpx(), rows = result.value, last = rows[rows.length - 1];
    if (isoAge(last.date) > 30 || isoAge(last.date) < -1) throw new Error('Old valuation');
    let quoteResult = null;
    try {
      const candidate = await loadSpxQuote();
      // Reject quotes from an earlier UTC date; the daily snapshot has no intraday timestamp.
      if (candidate.value.time >= Date.parse(last.date + 'T00:00:00Z')) quoteResult = candidate;
    } catch { /* the dated valuation snapshot remains usable */ }
    const quote = quoteResult?.value;
    const pe = quote ? quote.price / last.eps : last.pe;
    const band = pe < 16 ? 'Below 16× band' : pe > 26 ? 'Above 26× band' : pe % 2 === 0 ? `At ${pe}× band` : `${Math.floor(pe / 2) * 2}–${Math.ceil(pe / 2) * 2}× band`;
    return { key: 'spx', title: 'S&P 500', metric: pe.toFixed(2), unit: '×', label: 'Forward P/E', detail: band,
      // Quote time is observation time, not download time; weekends retain the last market quote.
      foot: quote ? `${quoteResult.offline ? 'Cached' : 'Quote'} ${quoteStamp(quote.time)}` : `Snapshot ${shortDate(last.date)}${result.offline ? ' · cached' : ''}`,
      epsFoot: `EPS ${shortDate(last.date)} · StreetStats`,
      warning: !quote || quoteResult.offline || age(quote.time) > PD.hour || result.offline || isoAge(last.date) > 4,
      url: PD.spxSite, value: pe, quote, epsDate: last.date,
      series: rows.map((r) => ({ date: r.date, value: r.pe })) };
  } catch { return emptyCard('spx', 'S&P 500', 'Valuation unavailable', 'Open the valuation dashboard', PD.spxSite); }
}
function aqiLabel(aqi) {
  return aqi <= 50 ? 'Good' : aqi <= 100 ? 'Moderate' : aqi <= 150 ? 'Sensitive groups' : aqi <= 200 ? 'Unhealthy' : aqi <= 300 ? 'Very unhealthy' : 'Hazardous';
}
async function airCard(settings, locationResult) {
  if (!settings.airConsent) return emptyCard('air', 'AIR QUALITY', 'Enable air quality', 'Set location in Scriptable', setupUrl('air'));
  try {
    const result = await loadAir(settings, locationResult), d = result.value;
    return { key: 'air', title: 'AIR QUALITY', metric: String(Math.round(d.aqi)), label: 'US AQI · model',
      detail: `${aqiLabel(d.aqi)}${result.offline ? ' · cached' : result.locationCached && !result.manual ? ` · loc ${elapsed(result.locationAt)}` : ''}`, foot: `${shortDate(localDate(d.time))} ${clockText(d.time)}${result.offline ? ' · cache' : ''}`,
      attribution: 'CAMS / Open-Meteo', value: d.aqi, quality: aqiLabel(d.aqi), warning: result.offline || age(d.time) > 3 * PD.hour || (result.locationCached && !result.manual) || d.aqi > 100, url: PD.airSite };
  } catch { return emptyCard('air', 'AIR QUALITY', 'Air data unavailable', 'Open app to check location', setupUrl('air')); }
}
function trainLocationLabel(locationResult) {
  return `Location ${elapsed(locationResult.value.checkedAt)}${locationResult.cached ? ' · saved' : ''}`;
}
function travelCard(settings, locationResult) {
  // Manual origin always wins. A recent fix can indicate distance, not a country.
  if (!settings.autoLocation || settings.origin || !validLocation(locationResult.value) || age(locationResult.value.checkedAt) > 6 * PD.hour) return null;
  const distance = distanceKm(locationResult.value, PD.singaporeReference);
  if (distance <= PD.travelThresholdKm) return null;
  const rounded = String(Math.round(distance)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const locationLabel = trainLocationLabel(locationResult);
  return { key: 'train', state: 'travel', title: 'WANDER MODE', metric: `~${rounded} km`,
    label: 'from Singapore', headline: 'Wander mode ✈',
    detail: locationResult.cached ? 'Miles from your last saved spot.' : 'Collecting miles, making memories.',
    foot: locationLabel, locationLabel, extra: 'Straight-line · SG centre',
    distanceKm: distance, warning: locationResult.cached, url: PD.site };
}
async function trainCard(settings, locationResult, preloaded, preloadedCoordinates) {
  const travel = travelCard(settings, locationResult);
  if (travel) return travel;
  if (!settings.autoLocation && !settings.origin) return emptyCard('train', 'LAST TRAIN', 'Nearest MRT → home', 'Enable location in Scriptable', setupUrl('train'));
  try {
    if (preloaded === null) throw new Error('Timetable unavailable');
    const result = preloaded || await loadTrainData(), data = result.value;
    const destination = resolveStation(settings.destination, data.stations);
    if (!destination) return emptyCard('train', 'LAST TRAIN', 'Set destination', 'Choose a valid home station', setupUrl('train'));
    let origin, nearest, locationLabel;
    if (settings.origin) { origin = resolveStation(settings.origin, data.stations); locationLabel = 'Saved origin'; }
    else {
      if (!validLocation(locationResult.value) || age(locationResult.value.checkedAt) > 6 * PD.hour) return emptyCard('train', 'LAST TRAIN', 'Location unavailable', 'Open app to update location', setupUrl('train'));
      if (preloadedCoordinates === null) throw new Error('Station coordinates unavailable');
      const coordinates = preloadedCoordinates || await loadStations();
      nearest = nearestStation(locationResult.value, coordinates.value.stations, data.stations);
      if (!nearest || nearest.distance > 5) return emptyCard('train', 'LAST TRAIN', 'No nearby MRT', 'Over 5 km from a mapped exit', mapsUrl(destination.name));
      origin = resolveStation(nearest.station.id, data.stations);
      locationLabel = trainLocationLabel(locationResult);
    }
    if (!origin) return emptyCard('train', 'LAST TRAIN', 'Origin unavailable', 'Choose an origin in the app', setupUrl('train'));
    if (origin.id === destination.id) {
      if (settings.origin) return { key: 'train', state: 'station', title: 'SAVED ROUTE', metric: destination.name,
        destinationCode: destination.codes?.[0], label: 'Same origin & home station', detail: 'Tap for transit directions', foot: locationLabel, url: mapsUrl(destination.name) };
      const nearby = nearest.distance <= PD.homeMrtRadiusKm;
      return { key: 'train', state: nearby ? 'home' : 'near-home', title: nearby ? 'HOME TURF' : 'HOME STATION',
        metric: nearby ? locationResult.cached ? 'Home turf, last seen' : 'Home turf :)' : 'Home MRT is nearest',
        label: nearby ? `${destination.name} is nearby` : `${destination.name} · ${nearest.distance.toFixed(1)} km away`,
        detail: locationResult.cached ? 'From your saved location' : 'Take the last stretch easy.',
        foot: locationLabel, locationLabel, extra: nearby ? 'Nearest MRT · tap for directions' : 'Straight-line · tap for directions',
        destination: destination.name, destinationCode: destination.codes?.[0], warning: locationResult.cached, url: mapsUrl(destination.name) };
    }
    const serviceDate = singaporeServiceDate();
    const years = Object.keys(data.holidays).map((d) => d.slice(0, 4));
    if (!years.includes(serviceDate.slice(0, 4)) || isoAge(data.date) > 180) return emptyCard('train', 'LAST TRAIN', 'Timetable too old', 'Check the train dashboard', PD.trainSite);
    const engine = makeTrainEngine(data);
    const journey = engine.calculateLastTrain({ originId: origin.id, destinationId: destination.id, date: serviceDate, bufferMinutes: settings.buffer }).recommended;
    if (!journey) return emptyCard('train', 'LAST TRAIN', 'No route available', `${origin.name} → ${destination.name}`, PD.trainSite);
    const departed = engine.hasDeparturePassed(serviceDate, journey.boardBy, new Date());
    const time = minuteText(journey.boardBy);
    const stale = isoAge(data.date) > 45;
    return { key: 'train', state: 'journey', title: 'LAST TRAIN', metric: departed && !stale ? 'Ended' : time,
      label: stale ? 'Historical estimate' : departed ? `Last board-by ${time} SGT` : `${journey.confidence !== 'exact' ? 'Est. ' : ''}board-by · SGT`,
      detail: `${locationResult.cached && !settings.origin ? 'Saved fix: ' : ''}${origin.name} → ${destination.name}`,
      foot: stale ? `${shortDate(data.date)} · verify` : `${shortDate(data.date)} · table`,
      extra: `${locationLabel} · station-to-station only`, warning: stale || result.offline || locationResult.cached || departed,
      url: PD.trainSite, maps: mapsUrl(destination.name), route: journey, locationLabel, sourceDate: data.date,
      origin: origin.name, destination: destination.name,
      arrive: minuteText(journey.arriveBy),
      routeStops: [origin.name, ...journey.transfers.map((t) => data.stations.find((s) => s.id === t.stationId)?.name || ''), destination.name],
      routeLines: journey.rides.map((ride) => {
        const pattern = data.patterns.find((p) => p.id === ride.patternId);
        return { id: pattern?.lineId || '', from: ride.fromCode, to: ride.toCode, stops: ride.stopCodes.length - 1 };
      }), transferCount: journey.transfers.length };
  } catch { return emptyCard('train', 'LAST TRAIN', 'Train data unavailable', 'Open the train dashboard', PD.trainSite); }
}
function chosenCards(family, parameter) {
  const p = String(parameter || '').trim().toLowerCase();
  const keys = ['sora', 'spx', 'train', 'air'];
  // Large is the Night Platform: train, rates, valuation and the NEA forecast (no AQI).
  if (family === 'large' || family === 'extraLarge') return p === 'nolev' ? ['train', 'sora', 'spx', 'weather'] : ['train', 'sora', 'spx', 'weather', 'leverage'];
  if (family === 'small' || family.startsWith('accessory')) return [keys.includes(p) ? p : 'sora'];
  if (p === 'local') return ['train', 'air'];
  const chosen = [...new Set(p.split(',').map((x) => x.trim()).filter((x) => keys.includes(x)))];
  return chosen.length === 2 ? chosen : ['sora', 'spx'];
}
function widgetDimensions(family) {
  // Apple HIG point sizes. Unknown/new displays use a conservative 321pt grid.
  const screen = Device.screenSize(), width = Math.min(screen.width, screen.height), height = Math.max(screen.width, screen.height);
  const sizes = {
    '320x568': [141, 292, 311], '375x667': [148, 321, 324], '414x736': [159, 348, 357],
    '360x780': [155, 329, 345], '375x812': [155, 329, 345], '390x844': [158, 338, 354],
    '393x852': [158, 338, 354], '402x874': [162, 344, 366], '414x896': [169, 360, 379],
    '428x926': [170, 364, 382], '430x932': [170, 364, 382], '440x956': [174, 374, 394],
  };
  const [small, wide, tall] = sizes[`${width}x${height}`] || (width <= 360 ? [141, 292, 311] : [148, 321, 324]);
  return family === 'small' ? { width: small, height: small } : { width: wide, height: family === 'medium' ? small : tall };
}
function addText(stack, value, size, hex = COLORS.text, weight = 'medium', scale = 0.8) {
  const item = stack.addText(String(value));
  item.font = weight === 'bold' ? Font.boldRoundedSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.mediumSystemFont(size);
  item.textColor = color(hex); item.lineLimit = 1; item.minimumScaleFactor = scale;
  return item;
}
function fixedRow(parent, width, height) {
  const row = parent.addStack(); row.layoutHorizontally(); row.size = new Size(width, height); row.centerAlignContent(); return row;
}
function column(parent, width, height) {
  const stack = parent.addStack(); stack.layoutVertically(); stack.size = new Size(width, height); return stack;
}
function textLine(parent, text, width, height, size, hex = COLORS.text, weight = 'medium', centered = false) {
  const row = fixedRow(parent, width, height);
  if (centered) row.addSpacer();
  addText(row, text, size, hex, weight);
  // WidgetText alignment does not affect text inside stacks. A trailing flexible
  // spacer explicitly anchors leading rows; both sides are used only for centring.
  row.addSpacer();
  return row;
}
function canvas(width, height) {
  const ctx = new DrawContext(); ctx.size = new Size(width, height); ctx.opaque = false; ctx.respectScreenScale = true; return ctx;
}
function stroke(ctx, points, hex, width = 1, alpha = 1) {
  if (points.length < 2) return;
  const path = new Path(); path.move(new Point(points[0].x, points[0].y));
  for (const p of points.slice(1)) path.addLine(new Point(p.x, p.y));
  ctx.addPath(path); ctx.setStrokeColor(new Color(hex, alpha)); ctx.setLineWidth(width); ctx.strokePath();
}
function disc(ctx, x, y, radius, hex, alpha = 1) {
  ctx.setFillColor(new Color(hex, alpha)); ctx.fillEllipse(new Rect(x - radius, y - radius, radius * 2, radius * 2));
}
function addGraphic(parent, image, width, height) {
  const item = parent.addImage(image); item.imageSize = new Size(width, height); return item;
}
function backdrop(width, height) {
  const ctx = canvas(width, height); ctx.setFillColor(color(COLORS.background)); ctx.fillRect(new Rect(0, 0, width, height));
  // Static lighting and drafting-paper dots, never decorative market data.
  for (let i = 9; i > 0; i--) disc(ctx, width * 0.36, height * 0.19, width * (0.15 + i * 0.04), '6650AA', 0.018);
  for (let x = 18; x < width; x += 14) for (let y = 20; y < height * 0.57; y += 14) disc(ctx, x, y, 0.5, 'C5BBEE', 0.10);
  return ctx.getImage();
}
function chartGeometry(series, width, height, fields = ['value']) {
  const rows = (series || []).filter((r) => validIso(r.date) && fields.every((f) => finite(r[f])));
  if (rows.length < 2) return null;
  const values = rows.flatMap((r) => fields.map((f) => r[f]));
  const low = Math.min(...values), high = Math.max(...values), span = Math.max(high - low, Math.abs(high) * 0.02, 0.01);
  const first = Date.parse(rows[0].date), last = Date.parse(rows[rows.length - 1].date);
  const x = (r, index) => 3 + (last > first ? (Date.parse(r.date) - first) / (last - first) : index / (rows.length - 1)) * (width - 6);
  const y = (value) => 3 + (0.5 + (high + low) / (2 * span) - value / span) * (height - 6);
  return { low, high, count: rows.length, paths: fields.map((f) => rows.map((r, i) => ({ x: x(r, i), y: y(r[f]) }))) };
}
function sparkline(series, width, height, multi = false) {
  const ctx = canvas(width, height), geometry = chartGeometry(series, width, height, multi ? ['value', 'm1', 'm3'] : ['value']);
  for (const fraction of [0.15, 0.5, 0.85]) stroke(ctx, [{ x: 1, y: height * fraction }, { x: width - 1, y: height * fraction }], '8D9FB9', 0.5, 0.16);
  if (!geometry) return ctx.getImage(); // Missing series must never become a made-up waveform.
  const main = geometry.paths[0], fill = new Path();
  fill.move(new Point(main[0].x, height - 1));
  for (const p of main) fill.addLine(new Point(p.x, p.y));
  fill.addLine(new Point(main[main.length - 1].x, height - 1)); fill.closeSubpath();
  ctx.addPath(fill); ctx.setFillColor(new Color(multi ? COLORS.sora : COLORS.spx, 0.09)); ctx.fillPath();
  if (multi) {
    stroke(ctx, geometry.paths[2], COLORS.m3, 1.1, 0.9);
    stroke(ctx, geometry.paths[1], COLORS.m1, 1.1, 0.95);
  }
  stroke(ctx, main, multi ? COLORS.sora : COLORS.spx, 5, 0.08);
  stroke(ctx, main, multi ? COLORS.sora : COLORS.spx, 1.8);
  const end = main[main.length - 1]; disc(ctx, end.x, end.y, 2.5, multi ? COLORS.sora : COLORS.spx);
  return ctx.getImage();
}
function arcPoints(cx, cy, radius, start, end, steps = 30) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (start + (end - start) * i / steps) * Math.PI / 180;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}
function peDial(value, width, height) {
  const ctx = canvas(width, height), cx = width / 2, cy = height - 4, radius = Math.min(width / 2 - 7, height - 7);
  for (let i = 0; i < 5; i++) stroke(ctx, arcPoints(cx, cy, radius, 182 + i * 36, 214 + i * 36), ['577CBA', '769FDA', 'A4CFFF', 'C0ABEE', 'E2AEBA'][i], 3, 0.85);
  for (let i = 0; i <= 10; i++) {
    const angle = 180 + i * 18;
    const a = arcPoints(cx, cy, radius - 5, angle, angle)[0], b = arcPoints(cx, cy, radius - (i % 2 ? 7 : 9), angle, angle)[0];
    stroke(ctx, [a, b], COLORS.spx, 0.8, 0.55);
  }
  if (finite(value)) {
    const angle = 180 + Math.min(1, Math.max(0, (value - 16) / 10)) * 180;
    const marker = arcPoints(cx, cy, radius, angle, angle)[0];
    disc(ctx, marker.x, marker.y, 4.2, COLORS.background); disc(ctx, marker.x, marker.y, 2.6, COLORS.text);
  }
  return ctx.getImage();
}
function airColor(value) {
  return value <= 50 ? COLORS.air : value <= 100 ? 'E4D579' : value <= 150 ? 'FFB45B' : value <= 200 ? 'FF8898' : value <= 300 ? 'C6A4EE' : 'E685C8';
}
function airDial(value, size, metric = finite(value) ? String(Math.round(value)) : '—') {
  const ctx = canvas(size, size), center = size / 2, radius = size / 2 - 3;
  // 30 calibrated ticks represent 0–300 US AQI. The number remains unclamped.
  for (let i = 0; i < 30; i++) {
    const angle = 140 + i * (260 / 29), a = arcPoints(center, center, radius - 4, angle, angle)[0], b = arcPoints(center, center, radius, angle, angle)[0];
    const lit = finite(value) && (i + 1) * 10 <= Math.min(300, Math.max(0, value));
    stroke(ctx, [a, b], lit ? airColor((i + 1) * 10) : '5E708F', 2, lit ? 1 : 0.28);
  }
  // Draw the whole value in the same Retina canvas as the dial. Native stack
  // spacers can compress a 3-digit label to “2…” even in a fixed-width gauge.
  // Reserve the inner circle, budget a generous 0.72 em per digit, and never
  // clamp the printed value when the 0–300 tick ring saturates.
  const textWidth = Math.max(12, size - 18), digits = String(metric).length;
  const fontSize = Math.min(30, size * 0.44, textWidth / (Math.max(1, digits) * 0.72));
  const textHeight = fontSize * 1.35;
  ctx.setFont(Font.boldRoundedSystemFont(fontSize));
  ctx.setTextColor(color(finite(value) ? airColor(value) : COLORS.muted));
  ctx.setTextAlignedCenter();
  ctx.drawTextInRect(String(metric), new Rect((size - textWidth) / 2, (size - textHeight) / 2, textWidth, textHeight));
  return ctx.getImage();
}
const LINE_COLORS = { NS: 'E94D51', EW: '15864D', CG: '15864D', NE: '874DBB', CC: 'C58C15', DT: '2671C9', TE: '9A593D' };
function routeRail(card, width, height) {
  const ctx = canvas(width, height), lines = card.routeLines || [];
  if (!lines.length) return ctx.getImage();
  const total = lines.reduce((sum, line) => sum + Math.max(1, line.stops || 1), 0);
  let x = 3;
  for (const line of lines) {
    const length = (width - 6) * Math.max(1, line.stops || 1) / total;
    stroke(ctx, [{ x, y: height / 2 }, { x: x + length, y: height / 2 }], LINE_COLORS[line.id] || COLORS.ticketMuted, 3.5);
    disc(ctx, x, height / 2, 2.7, COLORS.ticketInk); disc(ctx, x, height / 2, 1.3, COLORS.train); x += length;
  }
  disc(ctx, width - 3, height / 2, 2.7, COLORS.ticketInk); disc(ctx, width - 3, height / 2, 1.3, COLORS.train);
  return ctx.getImage();
}
function ticketBackdrop(width, height, split, horizontal = false) {
  const ctx = canvas(width, height); ctx.setFillColor(color(COLORS.train)); ctx.fillRect(new Rect(0, 0, width, height));
  // Filled 2pt dots stay legible at Home Screen size; faint sub-point strokes do not.
  if (horizontal) {
    for (let x = 11; x < width - 8; x += 5) disc(ctx, x, split, 1, COLORS.ticketInk, 0.65);
    disc(ctx, 0, split, 4.5, COLORS.background); disc(ctx, width, split, 4.5, COLORS.background);
  } else {
    for (let y = 11; y < height - 8; y += 5) disc(ctx, split, y, 1, COLORS.ticketInk, 0.65);
    disc(ctx, split, 0, 4.5, COLORS.background); disc(ctx, split, height, 4.5, COLORS.background);
  }
  return ctx.getImage();
}
function sourceLine(parent, card, width, size = 8) {
  return textLine(parent, card.foot, width, 11, size, card.warning ? COLORS.warning : COLORS.faint);
}
function drawSora(parent, card, width, height) {
  const stack = column(parent, width, height); stack.url = card.url;
  const title = fixedRow(stack, width, 12);
  addText(title, 'SORA · O/N', 10, COLORS.sora, 'semibold'); title.addSpacer();
  if (width >= 140 && card.series) addText(title, `${card.series.length} obs`, 8, COLORS.faint);
  stack.addSpacer(2);
  textLine(stack, `${card.metric}${card.unit || ''}`, width, 38, width < 140 ? 28 : 31, COLORS.text, 'bold');
  textLine(stack, card.unavailable ? card.label : card.detail, width, 13, 9, card.unavailable ? COLORS.warning : COLORS.muted);
  const chartHeight = Math.max(12, height - 80);
  if (card.series?.length > 1) addGraphic(stack, sparkline(card.series, width, chartHeight, true), width, chartHeight);
  else {
    const missing = column(stack, width, chartHeight); missing.addSpacer();
    if (chartHeight >= 12) textLine(missing, card.unavailable ? 'NO RATE SIGNAL' : 'History unavailable', width, 11, 8, COLORS.faint);
  }
  stack.addSpacer(4); sourceLine(stack, card, width);
  return stack;
}
function drawSpx(parent, card, width, height) {
  const stack = column(parent, width, height); stack.url = card.url;
  textLine(stack, 'S&P 500', width, 12, 10, COLORS.spx, 'semibold', true);
  textLine(stack, 'Forward P/E', width, 12, 9, COLORS.muted, 'medium', true);
  const showHistory = height >= 126 && card.series?.length > 1;
  const dialHeight = Math.max(35, Math.min(66, height - 71 - (showHistory ? 14 : 0)));
  const gauge = column(stack, width, dialHeight); gauge.backgroundImage = peDial(card.value, width, dialHeight);
  const metricSize = width < 110 ? 19 : width < 130 ? 22 : 25;
  gauge.addSpacer(); textLine(gauge, `${card.metric}${card.unit || ''}`, width, Math.ceil(metricSize * 1.2), metricSize, COLORS.text, 'bold', true);
  const range = fixedRow(stack, width, 10); addText(range, '16×', 8, COLORS.faint); range.addSpacer(); addText(range, '26×', 8, COLORS.faint);
  textLine(stack, card.unavailable ? card.label : card.detail, width, 12, 8, card.unavailable ? COLORS.warning : COLORS.muted, 'medium', true);
  if (showHistory) addGraphic(stack, sparkline(card.series, width, 14), width, 14);
  stack.addSpacer();
  sourceLine(stack, card, width);
  if (card.epsFoot) textLine(stack, card.epsFoot, width, 11, 8, COLORS.faint);
  return stack;
}
function ticketStamp(state, size) {
  const ctx = canvas(size, size), c = size / 2, r = size * 0.39;
  stroke(ctx, arcPoints(c, c, r, 0, 360, 60), COLORS.ticketMuted, 1, 0.35);
  if (state === 'travel') {
    // A tiny hand-drawn globe: no external graphics or location sharing.
    stroke(ctx, arcPoints(c, c, r * 0.60, 0, 360, 40), COLORS.ticketInk, 1.1, 0.7);
    stroke(ctx, [{x:c-r*.60,y:c},{x:c+r*.60,y:c}], COLORS.ticketInk, 0.8, 0.6);
    for (const direction of [-1, 1]) stroke(ctx, [
      {x:c,y:c-r*.60},{x:c+direction*r*.23,y:c-r*.25},{x:c+direction*r*.23,y:c+r*.25},{x:c,y:c+r*.60},
    ], COLORS.ticketInk, 0.8, 0.6);
  } else if (['home', 'near-home', 'station'].includes(state)) {
    stroke(ctx, [{x:c-r*.55,y:c},{x:c,y:c-r*.46},{x:c+r*.55,y:c}], COLORS.ticketInk, 1.5, 0.7);
    stroke(ctx, [{x:c-r*.38,y:c-r*.08},{x:c-r*.38,y:c+r*.42},{x:c+r*.38,y:c+r*.42},{x:c+r*.38,y:c-r*.08}], COLORS.ticketInk, 1.3, 0.7);
    stroke(ctx, [{x:c-r*.10,y:c+r*.42},{x:c-r*.10,y:c+r*.10},{x:c+r*.10,y:c+r*.10},{x:c+r*.10,y:c+r*.42}], COLORS.ticketInk, 1.1, 0.7);
  } else {
    // A transit emblem is decoration, never a made-up route or departure.
    stroke(ctx, [{x:c-r*.35,y:c+r*.3},{x:c-r*.35,y:c-r*.4},{x:c+r*.35,y:c-r*.4},{x:c+r*.35,y:c+r*.3},{x:c-r*.35,y:c+r*.3}], COLORS.ticketInk, 1.2, 0.7);
    stroke(ctx, [{x:c-r*.35,y:c-r*.03},{x:c+r*.35,y:c-r*.03}], COLORS.ticketInk, 1, 0.7);
    for (const direction of [-1, 1]) stroke(ctx, [{x:c+direction*r*.2,y:c+r*.3},{x:c+direction*r*.4,y:c+r*.55}], COLORS.ticketInk, 1, 0.7);
  }
  return ctx.getImage();
}
function drawTicket(parent, card, width, height) {
  const stack = column(parent, width, height), pad = 9, inner = width - pad * 2;
  stack.url = card.url; stack.cornerRadius = 15; stack.setPadding(pad, pad, pad, pad);
  const horizontal = width >= 235, journey = Boolean(card.route && card.origin && card.destination);
  const stubHeight = journey ? 20 : 22, gutter = journey ? 8 : 10;
  const split = horizontal ? Math.round(width * (journey ? 0.63 : 0.74)) : height - pad - stubHeight - gutter / 2;
  stack.backgroundImage = ticketBackdrop(width, height, split, !horizontal);
  if (!journey) {
    // Every state keeps its ticket silhouette. Only actual journeys show a time;
    // home/travel stubs carry an emblem and verified station code or mode label.
    const travel = card.state === 'travel', home = ['home', 'near-home', 'station'].includes(card.state);
    const label = travel ? 'AWAY' : home ? card.destinationCode || 'HOME' : 'MRT';
    const headline = card.unavailable ? card.label : card.metric;
    const title = travel ? 'WANDER MODE' : card.state === 'station' ? 'SAVED ROUTE' : 'LAST TRAIN / HOME';
    if (horizontal) {
      const leftWidth = split - pad - 9, rightWidth = inner - leftWidth - 18, contentHeight = height - pad * 2;
      const content = fixedRow(stack, inner, contentHeight), main = column(content, leftWidth, contentHeight);
      textLine(main, title, leftWidth, 11, 8, COLORS.ticketInk, 'semibold');
      main.addSpacer(3);
      textLine(main, headline, leftWidth, 26, travel ? 23 : headline.length > 18 ? 16 : 22, COLORS.ticketInk, 'bold');
      textLine(main, card.unavailable ? card.detail : card.label, leftWidth, 12, 9, COLORS.ticketMuted);
      main.addSpacer();
      textLine(main, card.locationLabel || card.foot, leftWidth, 10, 8, COLORS.ticketInk, 'semibold');
      textLine(main, travel ? 'Straight-line · SG centre' : card.extra || card.detail, leftWidth, 10, 8, COLORS.ticketMuted);
      content.addSpacer(18);
      const stub = column(content, rightWidth, contentHeight); stub.addSpacer();
      const stamp = fixedRow(stub, rightWidth, 37); stamp.addSpacer(); addGraphic(stamp, ticketStamp(card.state, 37), 37, 37); stamp.addSpacer();
      stub.addSpacer(3); textLine(stub, label, rightWidth, 12, 9, COLORS.ticketInk, 'semibold', true); stub.addSpacer();
    } else {
      const main = column(stack, inner, height - pad * 2 - stubHeight - gutter);
      textLine(main, title, inner, 10, 8, COLORS.ticketInk, 'semibold'); main.addSpacer(2);
      const headlineSize = travel ? 18 : headline.length > 15 ? Math.max(8, Math.min(12, inner / (headline.length * 0.56 * 0.8))) : 16;
      textLine(main, headline, inner, 22, headlineSize, COLORS.ticketInk, 'bold');
      textLine(main, card.unavailable ? card.detail : card.label, inner, 12, 9, COLORS.ticketMuted);
      main.addSpacer();
      textLine(main, card.locationLabel || card.foot, inner, 10, 8, COLORS.ticketInk, 'semibold');
      if (travel) textLine(main, 'Straight-line · SG centre', inner, 10, 8, COLORS.ticketMuted);
      stack.addSpacer(gutter);
      const stub = fixedRow(stack, inner, stubHeight); stub.addSpacer();
      addGraphic(stub, ticketStamp(card.state, stubHeight), stubHeight, stubHeight); stub.addSpacer(6);
      addText(stub, label, 9, COLORS.ticketInk, 'semibold'); stub.addSpacer();
    }
    return stack;
  }
  if (horizontal) {
    const leftWidth = split - pad - 9, rightWidth = inner - leftWidth - 18;
    const content = fixedRow(stack, inner, height - pad * 2), route = column(content, leftWidth, height - pad * 2);
    textLine(route, 'LAST TRAIN / HOME', leftWidth, 11, 8, COLORS.ticketInk, 'semibold');
    route.addSpacer(2);
    textLine(route, `${card.detail?.startsWith('Saved fix:') ? 'Saved fix: ' : ''}${card.origin}`, leftWidth, 12, 9, COLORS.ticketMuted);
    textLine(route, `→ ${card.destination}`, leftWidth, 22, 17, COLORS.ticketInk, 'bold');
    addGraphic(route, routeRail(card, leftWidth, 8), leftWidth, 8);
    route.addSpacer();
    textLine(route, `${card.label === 'Historical estimate' ? 'Historical' : card.label} · ${card.foot}`, leftWidth, 11, 8, COLORS.ticketInk, 'semibold');
    textLine(route, card.locationLabel || 'Station-to-station estimate', leftWidth, 10, 8, COLORS.ticketMuted);
    content.addSpacer(18);
    const time = column(content, rightWidth, height - pad * 2);
    textLine(time, 'SGT', rightWidth, 11, 8, COLORS.ticketMuted, 'semibold', true);
    time.addSpacer();
    textLine(time, card.metric, rightWidth, 34, card.metric.length > 6 ? 22 : 28, COLORS.ticketInk, 'bold', true);
    textLine(time, 'BOARD BY', rightWidth, 11, 8, COLORS.ticketMuted, 'semibold', true);
    time.addSpacer();
  } else {
    const mainHeight = height - pad * 2 - stubHeight - gutter, main = column(stack, inner, mainHeight);
    textLine(main, 'LAST TRAIN / HOME', inner, 11, 8, COLORS.ticketInk, 'semibold');
    textLine(main, card.metric, inner, 35, card.metric.length > 6 ? 22 : 29, COLORS.ticketInk, 'bold');
    textLine(main, card.label, inner, 12, 9, COLORS.ticketInk, 'semibold');
    textLine(main, card.detail, inner, 12, 9, COLORS.ticketMuted);
    if (mainHeight >= 79 && card.routeLines?.length) addGraphic(main, routeRail(card, inner, 9), inner, 9);
    main.addSpacer(); stack.addSpacer(gutter);
    const stub = column(stack, inner, stubHeight);
    if (card.locationLabel) textLine(stub, card.locationLabel, inner, 10, 8, COLORS.ticketMuted);
    textLine(stub, card.foot, inner, 10, 8, COLORS.ticketInk, 'semibold');
  }
  return stack;
}
function drawAir(parent, card, width, height, rail = false) {
  const stack = column(parent, width, height); stack.url = card.url;
  if (rail) {
    const row = fixedRow(stack, width, height), gaugeSize = Math.min(46, height - 4);
    addGraphic(row, airDial(card.value, gaugeSize, card.metric), gaugeSize, gaugeSize);
    row.addSpacer(8); const textWidth = width - gaugeSize - 8, details = column(row, textWidth, height);
    details.addSpacer();
    textLine(details, 'US AQI · model', textWidth, 12, 9, COLORS.air, 'semibold');
    textLine(details, card.unavailable ? card.label : card.detail, textWidth, 12, 9, card.warning ? COLORS.warning : COLORS.text);
    if (card.attribution) textLine(details, card.attribution, textWidth, 10, 8, COLORS.faint);
    textLine(details, card.foot, textWidth, 10, 8, COLORS.faint); details.addSpacer();
  } else {
    textLine(stack, 'AIR / US AQI', width, 12, 9, COLORS.air, 'semibold', true);
    const gaugeSize = Math.min(width, Math.max(36, height - 60));
    const holder = fixedRow(stack, width, gaugeSize); holder.addSpacer();
    addGraphic(holder, airDial(card.value, gaugeSize, card.metric), gaugeSize, gaugeSize); holder.addSpacer();
    textLine(stack, card.unavailable ? card.label : card.detail, width, 12, 9, card.warning ? COLORS.warning : COLORS.text, 'medium', true);
    textLine(stack, 'US AQI · model', width, 11, 8, COLORS.muted, 'medium', true);
    if (card.attribution) textLine(stack, card.attribution, width, 10, 8, COLORS.faint, 'medium', true);
    stack.addSpacer(); sourceLine(stack, card, width);
  }
  return stack;
}
function drawInstrument(parent, card, width, height) {
  if (card.key === 'sora') return drawSora(parent, card, width, height);
  if (card.key === 'spx') return drawSpx(parent, card, width, height);
  if (card.key === 'train') return drawTicket(parent, card, width, height);
  return drawAir(parent, card, width, height);
}
function largeLayout(dimension) {
  const usableHeight = dimension.height - 24;
  const ticket = Math.round(95 + (dimension.height - 311) * 0.18), air = Math.round(52 + (dimension.height - 311) * 0.08);
  return { width: dimension.width - 24, finance: usableHeight - 16 - 21 - ticket - air, ticket, air };
}
// ---------------------------------------------------------------------------
// NIGHT PLATFORM: the large widget. Everything is drawn as pixels on a 338×354
// design grid, scaled to the device's large-widget size and snapped to @3x
// pixels. Scriptable cannot load a pixel font, so lettering is a 5×7 bitmap.
const NP = { ink: '1C1B19', paper: 'EFECE3', muted: '8A867C', ns: 'D42E12', ew: '009645', on: 'E0702A', m1: '2F6DB3', m3: '8A55B0', grey: 'B8B3A7' };
// Sprite colours inside the inverted (current-region) weather column.
const NP_INVERT = { '1C1B19': 'EFECE3', D9D5CA: '55524B', F2A93B: 'FFCF5C', '3E8ED8': '7FC2F5', '8A55B0': 'C7A2EE', E8E1C9: 'F3EEDD' };
const NP_SPRITES = {
  rain: { w: 20, h: 16, d: '6,0,6,2,1C1B19;4,2,2,2,1C1B19;6,2,6,2,D9D5CA;12,2,4,2,1C1B19;2,4,2,2,1C1B19;4,4,12,2,D9D5CA;16,4,2,2,1C1B19;0,6,2,2,1C1B19;2,6,16,2,D9D5CA;18,6,2,2,1C1B19;2,8,16,2,1C1B19;2,12,2,2,3E8ED8;8,12,2,2,3E8ED8;14,12,2,2,3E8ED8;0,14,2,2,3E8ED8;6,14,2,2,3E8ED8;12,14,2,2,3E8ED8' },
  thunder: { w: 20, h: 20, d: '6,0,6,2,1C1B19;4,2,2,2,1C1B19;6,2,6,2,D9D5CA;12,2,4,2,1C1B19;2,4,2,2,1C1B19;4,4,12,2,D9D5CA;16,4,2,2,1C1B19;0,6,2,2,1C1B19;2,6,16,2,D9D5CA;18,6,2,2,1C1B19;2,8,8,2,1C1B19;10,8,4,2,8A55B0;14,8,4,2,1C1B19;8,10,4,2,8A55B0;6,12,10,2,8A55B0;2,14,2,2,3E8ED8;10,14,4,2,8A55B0;0,16,2,2,3E8ED8;8,16,4,2,8A55B0;8,18,2,2,8A55B0' },
  cloud: { w: 20, h: 16, d: '6,2,6,2,1C1B19;4,4,2,2,1C1B19;6,4,6,2,D9D5CA;12,4,4,2,1C1B19;2,6,2,2,1C1B19;4,6,12,2,D9D5CA;16,6,2,2,1C1B19;0,8,2,2,1C1B19;2,8,16,2,D9D5CA;18,8,2,2,1C1B19;0,10,2,2,1C1B19;2,10,16,2,D9D5CA;18,10,2,2,1C1B19;2,12,16,2,1C1B19' },
  partly: { w: 20, h: 16, d: '12,0,4,2,F2A93B;10,2,8,2,F2A93B;10,4,8,2,F2A93B;4,6,6,2,1C1B19;10,6,2,2,D9D5CA;12,6,4,2,F2A93B;2,8,2,2,1C1B19;4,8,6,2,D9D5CA;10,8,6,2,1C1B19;0,10,2,2,1C1B19;2,10,14,2,D9D5CA;16,10,2,2,1C1B19;0,12,2,2,1C1B19;2,12,14,2,D9D5CA;16,12,2,2,1C1B19;2,14,14,2,1C1B19' },
  tennis: { w: 26, h: 26, d: '8,0,10,2,1C1B19;4,2,4,2,1C1B19;8,2,10,2,C4D13F;18,2,4,2,1C1B19;2,4,2,2,1C1B19;4,4,18,2,C4D13F;22,4,2,2,1C1B19;2,6,4,2,1C1B19;6,6,14,2,C4D13F;20,6,4,2,1C1B19;0,8,2,2,1C1B19;2,8,4,2,C4D13F;6,8,2,2,1C1B19;8,8,10,2,C4D13F;18,8,2,2,1C1B19;20,8,4,2,C4D13F;24,8,2,2,1C1B19;0,10,2,2,1C1B19;2,10,6,2,C4D13F;8,10,2,2,1C1B19;10,10,6,2,C4D13F;16,10,2,2,1C1B19;18,10,6,2,C4D13F;24,10,2,2,1C1B19;0,12,2,2,1C1B19;2,12,6,2,C4D13F;8,12,2,2,1C1B19;10,12,6,2,C4D13F;16,12,2,2,1C1B19;18,12,6,2,C4D13F;24,12,2,2,1C1B19;0,14,2,2,1C1B19;2,14,6,2,C4D13F;8,14,2,2,1C1B19;10,14,6,2,C4D13F;16,14,2,2,1C1B19;18,14,6,2,C4D13F;24,14,2,2,1C1B19;0,16,2,2,1C1B19;2,16,4,2,C4D13F;6,16,2,2,1C1B19;8,16,10,2,C4D13F;18,16,2,2,1C1B19;20,16,4,2,C4D13F;24,16,2,2,1C1B19;2,18,4,2,1C1B19;6,18,14,2,C4D13F;20,18,4,2,1C1B19;2,20,2,2,1C1B19;4,20,18,2,C4D13F;22,20,2,2,1C1B19;4,22,4,2,1C1B19;8,22,10,2,C4D13F;18,22,4,2,1C1B19;8,24,10,2,1C1B19' },
  film: { w: 22, h: 18, d: '0,0,22,2,1C1B19;0,2,2,2,1C1B19;4,2,2,2,1C1B19;6,2,10,2,EBA33A;16,2,2,2,1C1B19;20,2,2,2,1C1B19;0,4,6,2,1C1B19;6,4,10,2,EBA33A;16,4,6,2,1C1B19;0,6,2,2,1C1B19;4,6,2,2,1C1B19;6,6,10,2,EBA33A;16,6,2,2,1C1B19;20,6,2,2,1C1B19;0,8,6,2,1C1B19;6,8,10,2,EBA33A;16,8,6,2,1C1B19;0,10,2,2,1C1B19;4,10,2,2,1C1B19;6,10,10,2,EBA33A;16,10,2,2,1C1B19;20,10,2,2,1C1B19;0,12,6,2,1C1B19;6,12,10,2,EBA33A;16,12,6,2,1C1B19;0,14,2,2,1C1B19;4,14,2,2,1C1B19;6,14,10,2,EBA33A;16,14,2,2,1C1B19;20,14,2,2,1C1B19;0,16,22,2,1C1B19' },
  train: { w: 58, h: 14, d: '4,0,44,2,EFECE3;2,2,50,2,EFECE3;0,4,4,2,EFECE3;4,4,4,2,1C1B19;8,4,2,2,EFECE3;10,4,4,2,1C1B19;14,4,2,2,EFECE3;16,4,4,2,1C1B19;20,4,4,2,EFECE3;24,4,4,2,1C1B19;28,4,2,2,EFECE3;30,4,4,2,1C1B19;34,4,2,2,EFECE3;36,4,4,2,1C1B19;40,4,4,2,EFECE3;44,4,6,2,1C1B19;50,4,6,2,EFECE3;0,6,4,2,EFECE3;4,6,4,2,1C1B19;8,6,2,2,EFECE3;10,6,4,2,1C1B19;14,6,2,2,EFECE3;16,6,4,2,1C1B19;20,6,4,2,EFECE3;24,6,4,2,1C1B19;28,6,2,2,EFECE3;30,6,4,2,1C1B19;34,6,2,2,EFECE3;36,6,4,2,1C1B19;40,6,4,2,EFECE3;44,6,6,2,1C1B19;50,6,8,2,EFECE3;0,8,58,2,EFECE3;0,10,58,2,EFECE3;2,12,6,2,EFECE3;10,12,6,2,EFECE3;36,12,6,2,EFECE3;44,12,6,2,EFECE3' },
};
NP_SPRITES.partlyNight = { ...NP_SPRITES.partly, d: NP_SPRITES.partly.d.replaceAll('F2A93B', 'E8E1C9') };
// 5×7 bitmap font: seven rows per glyph, bit 16 is the leftmost column.
const NP_FONT = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  a: [0, 0, 14, 1, 15, 17, 15], b: [16, 16, 22, 25, 17, 17, 30], c: [0, 0, 14, 16, 16, 17, 14], d: [1, 1, 13, 19, 17, 17, 15],
  e: [0, 0, 14, 17, 31, 16, 14], f: [6, 9, 8, 28, 8, 8, 8], g: [0, 0, 15, 17, 15, 1, 14], h: [16, 16, 22, 25, 17, 17, 17],
  i: [4, 0, 12, 4, 4, 4, 14], j: [2, 0, 6, 2, 2, 18, 12], k: [16, 16, 18, 20, 24, 20, 18], l: [12, 4, 4, 4, 4, 4, 14],
  m: [0, 0, 26, 21, 21, 17, 17], n: [0, 0, 22, 25, 17, 17, 17], o: [0, 0, 14, 17, 17, 17, 14], p: [0, 0, 30, 17, 30, 16, 16],
  q: [0, 0, 15, 17, 15, 1, 1], r: [0, 0, 22, 25, 16, 16, 16], s: [0, 0, 15, 16, 14, 1, 30], t: [8, 8, 28, 8, 8, 9, 6],
  u: [0, 0, 17, 17, 17, 19, 13], v: [0, 0, 17, 17, 17, 10, 4], w: [0, 0, 17, 17, 21, 21, 10], x: [0, 0, 17, 10, 4, 10, 17],
  y: [0, 0, 17, 17, 15, 1, 14], z: [0, 0, 31, 2, 4, 8, 31],
  0: [14, 17, 17, 17, 17, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  ':': [0, 0, 16, 0, 16, 0, 0], '.': [0, 0, 0, 0, 0, 0, 16], "'": [16, 16, 0, 0, 0, 0, 0], '°': [24, 24, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 14, 0, 0, 0], '/': [1, 1, 2, 4, 8, 16, 16], '×': [0, 17, 10, 4, 10, 17, 0], '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8], '&': [12, 18, 20, 8, 21, 18, 13], '!': [4, 4, 4, 4, 4, 0, 4], '?': [14, 17, 1, 2, 4, 0, 4],
  ',': [0, 0, 0, 0, 0, 8, 16], '→': [0, 4, 2, 31, 2, 4, 0], '—': [0, 0, 0, 31, 0, 0, 0],
};
const NP_NARROW = new Set([':', '.', "'", '°', ',', '!']);
function npGlyph(ch) {
  const rows = NP_FONT[ch] || NP_FONT[String(ch).toUpperCase()] || (ch === ' ' ? null : NP_FONT['?']);
  if (!rows) return { rows: [0, 0, 0, 0, 0, 0, 0], width: 3, shift: 0 };
  if (!NP_NARROW.has(ch)) return { rows, width: 5, shift: 0 };
  // Trim narrow punctuation to the columns it actually uses.
  const used = [0, 1, 2, 3, 4].filter((c) => rows.some((r) => r & (16 >> c)));
  return { rows, width: used.length ? used[used.length - 1] - used[0] + 1 : 1, shift: used[0] || 0 };
}
function npTextWidth(text, scale = 1, gap = 1) {
  const chars = [...String(text)];
  return chars.reduce((sum, ch) => sum + npGlyph(ch).width * scale, 0) + Math.max(0, chars.length - 1) * gap * scale;
}
// The scene is recorded once in design units, then replayed into one image per
// tap zone (npTile). Each zone's stack then has real image content, which iOS
// requires for a stack's url to receive taps; empty overlay stacks never do.
const npSnap = (v) => Math.round(v * 3) / 3; // @3x device pixels keep pixel art crisp
function npPainter(dimension) {
  const s = Math.min(dimension.width / 338, dimension.height / 354);
  const ox = (dimension.width - 338 * s) / 2, oy = (dimension.height - 354 * s) / 2;
  const ops = [];
  const rect = (x, y, w, h, hex) => { if (w > 0 && h > 0) ops.push({ kind: 'rect', x, y, w, h, hex }); };
  const round = (x, y, w, h, r, hex) => ops.push({ kind: 'round', x, y, w, h, r, hex });
  const sprite = (name, x, y, invert = false) => {
    for (const part of NP_SPRITES[name].d.split(';')) {
      const [px, py, pw, ph, hex] = part.split(',');
      rect(x + Number(px), y + Number(py), Number(pw), Number(ph), invert ? NP_INVERT[hex] || hex : hex);
    }
  };
  // Draws pixel text; align 'left' | 'right' | 'center' relative to x. Returns the drawn width.
  const text = (value, x, y, scale, hex, gap = 1, align = 'left') => {
    const width = npTextWidth(value, scale, gap);
    // Offline tests pass NP_TRACE to read pixel lettering; Scriptable never defines it.
    if (typeof NP_TRACE !== 'undefined') NP_TRACE.push(String(value));
    let cursor = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    cursor = Math.round(cursor);
    for (const ch of String(value)) {
      const glyph = npGlyph(ch);
      glyph.rows.forEach((row, r) => {
        for (let c = 0; c < 5; c++) {
          if (!(row & (16 >> c))) continue;
          // Merge horizontal runs into one rect to keep the command count low.
          let run = 1; while (c + run < 5 && row & (16 >> (c + run))) run++;
          rect(cursor + (c - glyph.shift) * scale, y + r * scale, run * scale, scale, hex); c += run - 1;
        }
      });
      cursor += (glyph.width + gap) * scale;
    }
    return width;
  };
  return { s, ox, oy, ops, rect, round, sprite, text };
}
// Replays the recorded scene into one image covering design rect (zx, zy, zw, zh).
// Edges are snapped to the same @3x grid as the pixels, so adjacent tiles meet exactly.
function npTile(p, zx, zy, zw, zh) {
  const X0 = npSnap(p.ox + zx * p.s), Y0 = npSnap(p.oy + zy * p.s);
  const X1 = npSnap(p.ox + (zx + zw) * p.s), Y1 = npSnap(p.oy + (zy + zh) * p.s);
  const ctx = canvas(X1 - X0, Y1 - Y0);
  for (const op of p.ops) {
    const x0 = npSnap(p.ox + op.x * p.s), y0 = npSnap(p.oy + op.y * p.s);
    const x1 = npSnap(p.ox + (op.x + op.w) * p.s), y1 = npSnap(p.oy + (op.y + op.h) * p.s);
    if (x1 <= X0 || x0 >= X1 || y1 <= Y0 || y0 >= Y1) continue; // outside this tile
    ctx.setFillColor(color(op.hex));
    if (op.kind === 'rect') {
      const cx0 = Math.max(x0, X0), cy0 = Math.max(y0, Y0), cx1 = Math.min(x1, X1), cy1 = Math.min(y1, Y1);
      ctx.fillRect(new Rect(cx0 - X0, cy0 - Y0, cx1 - cx0, cy1 - cy0));
    } else {
      // Rounded shapes may extend past the tile edge; DrawContext clips them.
      const path = new Path();
      path.addRoundedRect(new Rect(p.ox + op.x * p.s - X0, p.oy + op.y * p.s - Y0, op.w * p.s, op.h * p.s), op.r * p.s, op.r * p.s);
      ctx.addPath(path); ctx.fillPath();
    }
  }
  return { image: ctx.getImage(), width: X1 - X0, height: Y1 - Y0 };
}
// Repeating 8×8 dither tile (2×2 dots) across a band.
function npDither(p, x, y, w, h, dots, hex) {
  for (let ty = 0; ty < h; ty += 8) for (let tx = 0; tx < w; tx += 8) {
    for (const [dx, dy] of dots) if (dy < h - ty && dx < w - tx) p.rect(x + tx + dx, y + ty + dy, 2, Math.min(2, h - ty - dy), hex);
  }
}
const NP_BANDS = [[[0, 0]], [[0, 0], [4, 4]], [[0, 0], [4, 0], [0, 4], [4, 4]], [[0, 0], [4, 0], [2, 2], [0, 4], [4, 4], [6, 6]]];
function npHero(p, card) {
  p.round(10, 10, 318, 160, 12, NP.ink);
  const journey = card.state === 'journey' && /^\d\d:\d\d$/.test(card.metric || '');
  // Night-sky dither glow above the tracks.
  NP_BANDS.forEach((dots, i) => npDither(p, 10, 106 + i * 6, 318, 6, dots, NP.paper));
  if (journey) {
    p.text('BOARD BY', 22, 24, 1, NP.paper, 2);
    p.text(card.metric, 22, 40, 8, NP.paper);
    if (card.arrive) {
      p.text('ARRIVE', 316, 58, 1, NP.paper, 2, 'right');
      p.text(card.arrive, 316, 75, 3, NP.paper, 1, 'right');
    }
  } else {
    const title = String(card.title || 'LAST TRAIN').toUpperCase(), headline = String(card.unavailable ? card.label : card.metric || '');
    p.text(title, 22, 24, 1, NP.paper, 2);
    const scale = [5, 4, 3, 2].find((k) => npTextWidth(headline, k) <= 294) || 2;
    p.text(headline, 22, 96 - 7 * scale - 8, scale, NP.paper);
  }
  // Route: line-coloured legs proportional to stops (min 18% each), with nodes and stop ticks.
  const lines = journey && card.routeLines?.length ? card.routeLines : [];
  const x0 = 26, x1 = 312, y = 130;
  if (lines.length) {
    const total = lines.reduce((sum, l) => sum + Math.max(1, l.stops || 1), 0);
    let widths = lines.map((l) => Math.max(1, l.stops || 1) / total);
    widths = widths.map((w) => Math.max(w, 0.18)); const sum = widths.reduce((a, b) => a + b, 0);
    let cursor = x0; const nodes = [x0];
    lines.forEach((line, i) => {
      const w = (x1 - x0) * widths[i] / sum, hex = { NS: NP.ns, EW: NP.ew, CG: NP.ew }[line.id] || LINE_COLORS[line.id] || NP.grey;
      p.rect(cursor, y, w, 4, hex);
      const stops = Math.max(1, line.stops || 1);
      for (let k = 1; k < stops; k++) p.rect(Math.round(cursor + (w * k) / stops) - 1, y + 4, 2, 2, NP.paper);
      cursor += w; nodes.push(cursor);
    });
    p.sprite('train', x0 + 40, 116);
    nodes.forEach((nx, i) => {
      const end = i === 0 || i === nodes.length - 1;
      if (end) { p.rect(nx - 4, y - 2, 8, 8, NP.paper); p.rect(nx - 2, y, 4, 4, NP.ink); }
      else { p.rect(nx - 5, y - 3, 10, 10, NP.ink); p.rect(nx - 3, y - 1, 6, 6, NP.paper); }
    });
    const names = card.routeStops || [card.origin, card.destination];
    const left = p.text(names[0] || '', 22, 145, 1, NP.paper, 1);
    const rightWidth = npTextWidth(names[names.length - 1] || '');
    p.text(names[names.length - 1] || '', 316, 145, 1, NP.paper, 1, 'right');
    // Interchanges are labelled only where they don't collide with the end labels.
    names.slice(1, -1).forEach((name, i) => {
      const w = npTextWidth(name), cx = Math.min(Math.max(nodes[i + 1], 22 + left + 8 + w / 2), 316 - rightWidth - 8 - w / 2);
      if (cx - w / 2 >= 22 + left + 6 && cx + w / 2 <= 316 - rightWidth - 6) p.text(name, cx, 145, 1, NP.paper, 1, 'center');
    });
  } else {
    p.rect(x0, y, x1 - x0, 4, NP.grey);
    p.text(String(card.unavailable ? card.detail || '' : card.label || card.detail || ''), 22, 145, 1, NP.paper, 1);
  }
}
function npChart(p, series, x, y, w, h) {
  const rows = (series || []).filter((r) => finite(r.value) && finite(r.m1) && finite(r.m3)).slice(-40);
  if (rows.length < 2) return;
  const values = rows.flatMap((r) => [r.value, r.m1, r.m3]);
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const cols = Math.floor(w / 2), steps = Math.floor(h / 2) - 1;
  const at = (field, c) => { const t = (c / (cols - 1)) * (rows.length - 1), i = Math.floor(t), f = t - i; return rows[i][field] + ((rows[Math.min(i + 1, rows.length - 1)][field] - rows[i][field]) * f); };
  // Back to front: 3M dotted, 1M dashed, O/N solid on top.
  for (const [field, hex, on] of [['m3', NP.m3, (c) => c % 2 === 0], ['m1', NP.m1, (c) => c % 4 < 2], ['value', NP.on, () => true]]) {
    let prev = null;
    for (let c = 0; c < cols; c++) {
      const row = Math.round(((max - at(field, c)) / span) * steps);
      if (on(c)) {
        const top = prev == null ? row : Math.min(prev, row), bottom = prev == null ? row : Math.max(prev, row);
        p.rect(x + c * 2, y + top * 2, 2, (bottom - top + 1) * 2, hex);
      }
      prev = row;
    }
  }
}
function npMarkets(p, sora, spx) {
  p.text('SORA', 22, 188, 1, NP.ink, 2);
  if (!sora || sora.unavailable) p.text('—', 22, 214, 2, NP.muted);
  else npChart(p, sora.series, 22, 206, 76, 48);
  const last = sora?.series?.[sora.series.length - 1];
  [['O/N', 'value', (x, y) => p.rect(x, y, 14, 4, NP.on)],
   ['1M', 'm1', (x, y) => { p.rect(x, y, 4, 4, NP.m1); p.rect(x + 8, y, 4, 4, NP.m1); }],
   ['3M', 'm3', (x, y) => { for (let k = 0; k < 4; k++) p.rect(x + k * 4, y, 2, 4, NP.m3); }]].forEach(([label, field, swatch], i) => {
    const rowY = 202 + i * 18;
    swatch(106, rowY + 7);
    p.text(label, 125, rowY + 5, 1, NP.ink, 1);
    const value = last && finite(last[field]) && !sora.unavailable ? last[field].toFixed(2) : '—';
    // Cached or out-of-date rates stay visible but muted, so stale numbers never look live.
    p.text(value, 157, rowY + 2, 2, sora?.warning ? NP.muted : NP.ink, 1);
  });
  p.text('SPY PE', 316, 188, 1, NP.ink, 2, 'right');
  const pe = spx && !spx.unavailable && finite(spx.value) ? spx.value : null;
  if (pe == null) { p.text('—', 316, 206, 3, NP.muted, 1, 'right'); return; }
  // US hours mean the quote is usually hours old in Singapore; only mute a truly stale snapshot.
  const peHex = !spx.quote && validIso(spx.epsDate || '') && isoAge(spx.epsDate) > 4 ? NP.muted : NP.ink;
  const xw = p.text('×', 316, 213, 2, peHex, 1, 'right');
  p.text(pe.toFixed(2), 316 - xw - 4, 206, 3, peHex, 1, 'right');
  // 16–26× valuation track; dithered band with an ink needle at the current multiple.
  const bx = 252, by = 236;
  for (let tx = 0; tx < 64; tx += 4) { p.rect(bx + tx, by + 2, 2, 2, NP.ink); p.rect(bx + tx + 2, by + 4, 2, 2, NP.ink); }
  const pos = Math.max(0, Math.min(61, Math.round(((pe - 16) / 10) * 61)));
  p.rect(bx + pos, by, 3, 8, NP.ink);
}
function npWeather(p, weather) {
  const regions = WEATHER_REGIONS, cellX = (i) => 68 + i * 30, rowY = (r) => 282 + r * 20;
  const current = regions.indexOf(weather?.region);
  if (current >= 0) p.round(cellX(current), 263, 30, 82, 3, NP.ink);
  regions.forEach((region, i) => p.text(region[0].toUpperCase(), cellX(i) + 15, 270, 1, i === current ? NP.paper : NP.ink, 1, 'center'));
  const value = weather?.value, periods = value?.periods || [];
  [0, 1, 2].forEach((r) => {
    const period = periods[r];
    p.text(period ? periodShort(period) : ['AFT', 'NIGHT', 'MORN'][r], 22, rowY(r) + 7, 1, NP.ink, 2);
    regions.forEach((region, i) => {
      const kind = period?.regions?.[region];
      if (!kind) { p.rect(cellX(i) + 12, rowY(r) + 9, 6, 2, i === current ? NP.paper : NP.grey); return; }
      const sprite = NP_SPRITES[kind];
      p.sprite(kind, cellX(i) + (30 - sprite.w) / 2, rowY(r) + 2, i === current);
    });
  });
}
function npLeverage(p, card) {
  p.text('LEVERAGE', 316, 257, 1, NP.ink, 2, 'right');
  const v = card && !card.unavailable ? card.value : null;
  const bx = 252, by = 294, track = (hex) => { for (let tx = 0; tx < 64; tx += 4) { p.rect(bx + tx, by + 2, 2, 2, hex); p.rect(bx + tx + 2, by + 4, 2, 2, hex); } };
  if (!v || !finite(v.gross)) {
    if (card?.setup || card?.pending) p.text(card.setup ? 'SET UP' : 'WAIT', 316, 272, 2, NP.muted, 1, 'right');
    else p.text('—', 316, 268, 3, NP.muted, 1, 'right');
    track(NP.grey);
    return;
  }
  // Like SPY PE: an old or estimated figure stays visible but muted.
  const hex = card.warning || v.estimated ? NP.muted : NP.ink;
  const xw = p.text('×', 316, 275, 2, hex, 1, 'right');
  p.text(v.gross.toFixed(2), 316 - xw - 4, 268, 3, hex, 1, 'right');
  track(NP.ink);
  const span = v.max - v.min;
  const pos = span > 0 ? Math.max(0, Math.min(61, Math.round(((v.gross - v.min) / span) * 61))) : 30;
  p.rect(bx + pos, by, 3, 8, hex);
  p.text(v.min.toFixed(2), bx - 3, by + 1, 1, NP.muted, 1, 'right');
}
function buildNightPlatform(widget, cards, dimension) {
  const byKey = Object.fromEntries(cards.map((c) => [c.key, c]));
  const p = npPainter(dimension);
  p.rect(0, 0, 338, 354, NP.paper);
  npHero(p, byKey.train || emptyCard('train', 'LAST TRAIN', 'Train data unavailable', 'Open the train dashboard', PD.trainSite));
  // When iOS last ran this widget, in the phone's time zone, and which build drew it.
  const ran = new Date(now());
  p.text('UPDATED ' + String(ran.getHours()).padStart(2, '0') + ':' + String(ran.getMinutes()).padStart(2, '0') + ' ' + PD_BUILD, 316, 24, 1, NP.grey, 1, 'right');
  npMarkets(p, byKey.sora, byKey.spx);
  npWeather(p, byKey.weather);
  npLeverage(p, byKey.leverage);
  p.sprite('tennis', 261, 313);
  p.sprite('film', 299, 317);
  widget.backgroundColor = color(NP.paper);
  // A tap that no section link catches opens a chooser of every destination.
  widget.url = runUrl('open=menu');
  const top = npSnap(p.oy), left = npSnap(p.ox);
  widget.setPadding(top, left, dimension.height - npSnap(p.oy + 354 * p.s), dimension.width - npSnap(p.ox + 338 * p.s));
  // Each tap zone holds its own slice of the drawing (design units).
  // The card layout before Night Platform opened every link, and its train card
  // was exactly this: a link stack with a drawn background image and solid text
  // on top. Night Platform's empty, picture-only and 1%-opacity-text link stacks
  // never caught a tap. So each zone copies the train card: the drawing is the
  // background, and one fully opaque character sits on it, coloured paper on the
  // zone's paper top-left corner so it can't be seen.
  const tile = (parent, zx, zy, zw, zh, url) => {
    const t = npTile(p, zx, zy, zw, zh), stack = column(parent, t.width, t.height);
    if (url) {
      stack.url = url;
      stack.backgroundImage = t.image;
      const anchor = stack.addText('.');
      anchor.font = Font.systemFont(8); anchor.textColor = color(NP.paper); anchor.lineLimit = 1; anchor.minimumScaleFactor = 1;
      stack.addSpacer();
    } else addGraphic(stack, t.image, t.width, t.height);
    return t;
  };
  const row = (zy, zh) => { const a = npSnap(p.oy + zy * p.s), b = npSnap(p.oy + (zy + zh) * p.s); return fixedRow(widget, npSnap(p.ox + 338 * p.s) - left, b - a); };
  tile(row(0, 178), 0, 0, 338, 178, byKey.train?.url || PD.trainSite);
  const markets = row(178, 80);
  // The SORA/SPY boundary sits clear of both the rates column and the 19.22× figure.
  tile(markets, 0, 178, 214, 80, byKey.sora?.url || PD.soraSite);
  tile(markets, 214, 178, 124, 80, byKey.spx?.url || PD.spxSite);
  const bottom = row(258, 96);
  tile(bottom, 0, 258, 246, 96, PD.weatherSite);
  const rightX0 = npSnap(p.ox + 246 * p.s), rightX1 = npSnap(p.ox + 338 * p.s);
  const right = column(bottom, rightX1 - rightX0, npSnap(p.oy + 354 * p.s) - npSnap(p.oy + 258 * p.s));
  tile(right, 246, 258, 92, 50, byKey.leverage?.url || setupUrl('leverage'));
  const yA = npSnap(p.oy + 308 * p.s), yB = npSnap(p.oy + 344 * p.s);
  const buttons = fixedRow(right, rightX1 - rightX0, yB - yA);
  tile(buttons, 246, 308, 10, 36, null);
  tile(buttons, 256, 308, 36, 36, PD.courtsSite);
  tile(buttons, 292, 308, 36, 36, PD.seerrSite);
  tile(buttons, 328, 308, 10, 36, null);
  tile(right, 246, 344, 92, 10, null);
  return widget;
}
function buildWidget(cards, family) {
  const widget = new ListWidget(); widget.backgroundColor = color(COLORS.background);
  widget.url = cards[0]?.url || PD.site;
  if (family.startsWith('accessory')) {
    widget.setPadding(0, 0, 0, 0);
    const card = cards[0];
    const title = card.key === 'spx' && card.epsDate ? `SPX E${card.epsDate.slice(8, 10)}/${card.epsDate.slice(5, 7)}` : card.key === 'air' ? 'US AQI model' : card.key === 'train' && card.label === 'Historical estimate' ? 'Historical train' : card.title;
    if (family === 'accessoryInline') addText(widget, `${title} ${card.metric}${card.unit || ''} · ${card.foot}`, 12);
    else {
      addText(widget, title, 10); addText(widget, `${card.metric}${card.unit || ''}`, 20, COLORS.text, 'bold');
      addText(widget, family === 'accessoryCircular' ? card.foot : `${card.label} · ${card.foot}`, family === 'accessoryCircular' ? 8 : 10);
    }
    return widget;
  }
  if (family === 'large' || family === 'extraLarge') return buildNightPlatform(widget, cards, widgetDimensions('large'));
  const dimension = widgetDimensions(family), pad = family === 'medium' ? 10 : 12;
  widget.setPadding(pad, pad, pad, pad); widget.backgroundImage = backdrop(dimension.width, dimension.height);
  const width = dimension.width - pad * 2, height = dimension.height - pad * 2;
  if (family === 'small') drawInstrument(widget, cards[0], width, height);
  else if (family === 'medium') {
    const row = fixedRow(widget, width, height), ratio = cards[0].key === 'train' ? 0.67 : 0.60, first = Math.floor((width - 8) * ratio);
    drawInstrument(row, cards[0], first, height); row.addSpacer(8); drawInstrument(row, cards[1], width - 8 - first, height);
  } else {
    const layout = largeLayout(dimension), byKey = Object.fromEntries(cards.map((c) => [c.key, c]));
    const header = fixedRow(widget, width, 16);
    addText(header, '◒  NIGHT SHIFT', 10, COLORS.text, 'semibold'); header.addSpacer();
    addText(header, `${clockText(now())} snapshot`, 8, COLORS.faint);
    widget.addSpacer(7);
    const finance = fixedRow(widget, width, layout.finance), soraWidth = Math.floor((width - 12) * 0.60);
    drawSora(finance, byKey.sora, soraWidth, layout.finance); finance.addSpacer(12); drawSpx(finance, byKey.spx, width - 12 - soraWidth, layout.finance);
    widget.addSpacer(7); drawTicket(widget, byKey.train, width, layout.ticket); widget.addSpacer(7);
    const footer = fixedRow(widget, width, layout.air), statusWidth = width < 290 ? 48 : 56;
    drawAir(footer, byKey.air, width - statusWidth - 12, layout.air, true); footer.addSpacer(12);
    const status = column(footer, statusWidth, layout.air); status.url = PD.site; status.addSpacer();
    textLine(status, 'SOURCES', statusWidth, 11, 8, COLORS.faint, 'semibold');
    const dots = fixedRow(status, statusWidth, 11);
    for (const c of cards) { const dot = dots.addStack(); dot.size = new Size(5, 5); dot.cornerRadius = 2.5; dot.backgroundColor = color(c.unavailable ? COLORS.bad : c.warning ? COLORS.warning : COLORS[c.key]); dots.addSpacer(5); }
    const warnings = cards.filter((c) => c.warning).length;
    textLine(status, warnings ? `${warnings} to check` : 'ALL SET', statusWidth, 11, 8, warnings ? COLORS.warning : COLORS.air); status.addSpacer();
  }
  return widget;
}
async function alertMessage(title, message) {
  const a = new Alert(); a.title = title; a.message = message; a.addAction('OK'); await a.presentAlert();
}
async function enableLocation(settings, clearOrigin = true) {
  const a = new Alert(); a.title = 'Use your location?';
  a.message = 'Find the closest mapped MRT exit on your device and plan the last train to your saved home station. iOS may limit widget location updates. Your saved fallback location stays on this device. Air quality has a separate sharing choice.';
  a.addAction('Enable automatic location'); a.addCancelAction('Cancel');
  if (await a.presentAlert() < 0) return false;
  settings.autoLocation = true; if (clearOrigin) settings.origin = ''; saveSettings(settings);
  const result = await currentLocation(settings);
  if (!result.value) await alertMessage('Location unavailable', 'Allow location for Scriptable in iPhone Settings, then run this setup again. You can also choose a station manually.');
  return Boolean(result.value);
}
async function setupTrain(settings) {
  const a = new Alert(); a.title = 'Last train home'; a.message = 'Default destination: Lakeside. Board-by is a timetable planning estimate, not live departures or walking directions.';
  a.addAction('Use nearest MRT automatically'); a.addAction('Set stations manually'); a.addAction('Open transit directions to home'); a.addCancelAction('Cancel');
  const choice = await a.presentSheet();
  if (choice === 0) await enableLocation(settings);
  else if (choice === 1) {
    let source;
    try { source = await loadTrainData(); } catch { await alertMessage('Stations unavailable', 'Connect to the internet and try again.'); return; }
    const b = new Alert(); b.title = 'Set your stations'; b.message = 'Use a full station name or code, such as EW26. Blank origin uses automatic location if enabled. Stored only on your device.';
    b.addTextField('Origin station', settings.origin); b.addTextField('Home station', settings.destination);
    b.addTextField('Transfer buffer, 0–15 min', String(settings.buffer)); b.addAction('Save'); b.addCancelAction('Cancel');
    if (await b.presentAlert() < 0) return;
    const input = b.textFieldValue(0).trim(), origin = input ? resolveStation(input, source.value.stations) : null;
    const destination = resolveStation(b.textFieldValue(1), source.value.stations), buffer = Number(b.textFieldValue(2));
    if ((input && !origin) || !destination || !Number.isInteger(buffer) || buffer < 0 || buffer > 15) { await alertMessage('Check station details', 'Choose valid full station names/codes and a whole-number buffer from 0 to 15. Nothing was changed.'); return; }
    settings.origin = origin?.id || ''; settings.destination = destination.id; settings.buffer = buffer; saveSettings(settings);
  } else if (choice === 2) {
    let name = 'Lakeside';
    try { name = resolveStation(settings.destination, (await loadTrainData()).value.stations)?.name || name; } catch { /* use default public station */ }
    Safari.open(mapsUrl(name));
  }
}
async function setupAir(settings) {
  const a = new Alert(); a.title = 'Air quality location';
  a.message = 'CAMS / Open-Meteo provides modelled US AQI, not Singapore PSI or a local sensor. To fetch it, your location rounded to 2 decimals (about 1 km) is sent to Open-Meteo. Your exact coordinates stay on this device.';
  a.addAction('Allow approximate current location'); a.addAction('Use coordinates I enter'); a.addAction('Turn off air quality'); a.addCancelAction('Cancel');
  const choice = await a.presentSheet();
  if (choice === 0) {
    if (!settings.autoLocation && !await enableLocation(settings, false)) return;
    settings.airConsent = true; settings.airMode = 'auto'; saveSettings(settings);
  } else if (choice === 1) {
    const b = new Alert(); b.title = 'Saved air-quality place'; b.message = 'These coordinates, rounded to 2 decimals, will be sent to Open-Meteo for US AQI. They are stored on this device.';
    b.addTextField('Latitude (−90 to 90)', settings.airLocation ? String(settings.airLocation.latitude) : '');
    b.addTextField('Longitude (−180 to 180)', settings.airLocation ? String(settings.airLocation.longitude) : '');
    b.addAction('Save and allow'); b.addCancelAction('Cancel');
    if (await b.presentAlert() < 0) return;
    const lat = b.textFieldValue(0).trim(), lon = b.textFieldValue(1).trim();
    const loc = { latitude: Number(lat), longitude: Number(lon), checkedAt: now() };
    if (!lat || !lon || !validLocation(loc)) { await alertMessage('Invalid coordinates', 'Enter valid decimal latitude and longitude. Nothing was changed.'); return; }
    settings.airConsent = true; settings.airMode = 'manual'; settings.airLocation = loc; saveSettings(settings);
  } else if (choice === 2) { settings.airConsent = false; settings.airLocation = null; saveSettings(settings); }
}
async function menu(settings) {
  const a = new Alert(); a.title = 'Pocket Desk'; a.message = 'NIGHT SHIFT. Your rates, market dial, homebound ticket and air signal. Local setup; source dates on every snapshot.';
  ['Preview large', 'Preview medium', 'Preview small', 'Set up last train', 'Set up air quality', 'Location & data notes', 'Turn off automatic location', 'Set up portfolio leverage'].forEach((x) => a.addAction(x));
  a.addCancelAction('Done');
  const choice = await a.presentSheet();
  if (choice < 0) return null;
  if (choice < 3) return ['large', 'medium', 'small'][choice];
  if (choice === 3) await setupTrain(settings);
  if (choice === 4) await setupAir(settings);
  if (choice === 5) await alertMessage('Snapshot, not a live feed', 'iOS decides refresh timing. Each card shows its own data time. Automatic location may fall back to a saved fix for up to 6 hours, clearly marked. MRT is selected by straight-line distance to a mapped exit; walking access can differ. Home turf means within 800 m of your nearest home MRT, not your exact home. Wander mode starts over 75 km from approximate Singapore centre (1.3521, 103.8198); the on-device great-circle distance is not a border or country check. Station exits: LTA / data.gov.sg, Singapore Open Data Licence: https://data.gov.sg/open-data-licence. Last-train tables older than 45 days are flagged; after 180 days no time is shown. Check operator notices. AQI is CAMS model data via Open-Meteo, with an approximate location sent only after you allow it. Small widgets have one tap target.');
  if (choice === 6) { settings.autoLocation = false; settings.location = null; saveSettings(settings); }
  if (choice === 7) await setupLeverage();
  return 'large';
}
// Every Night Platform destination, for taps that land on the widget as a whole.
async function openMenu(settings) {
  let home = 'Lakeside';
  try { home = resolveStation(settings.destination, (await loadTrainData()).value.stations)?.name || home; } catch { /* default public station */ }
  const items = [
    ['Last train planner', PD.trainSite], ['Directions home (Maps)', mapsUrl(home)], ['SORA rates', PD.soraSite],
    ['SPY P/E bands', PD.spxSite], ['NEA forecast', PD.weatherSite], ['Portfolio leverage', null],
    ['Courts', PD.courtsSite], ['Seerr', PD.seerrSite],
  ];
  const a = new Alert(); a.title = 'Open';
  items.forEach(([label]) => a.addAction(label)); a.addCancelAction('Cancel');
  const choice = await a.presentSheet();
  if (choice < 0) return;
  if (items[choice][1]) Safari.open(items[choice][1]); else await setupLeverage();
}
// Diagnostic: set a large widget's Parameter to "tapprobe" and tap the RIGHT END
// of each band (away from any words). Each band builds its link a different way;
// the alert names the band iOS delivered, or WHOLE WIDGET if the band's link was ignored.
function tapProbeWidget() {
  const dim = widgetDimensions('large'), padX = 12, padY = 8, W = Math.floor(dim.width - padX * 2), H = 22, HEAD = 11, GAP = 3;
  const w = new ListWidget(); w.backgroundColor = color(NP.paper); w.setPadding(padY, padX, padY, padX);
  w.url = runUrl('tapped=' + encodeURIComponent('WHOLE WIDGET (that band ignored the tap)'));
  const swatch = (hex) => { const c = canvas(W, H); c.setFillColor(color(hex)); c.fillRect(new Rect(0, 0, W, H)); return c.getImage(); };
  const bands = [
    ['A', 'colour + word', (st) => { st.backgroundColor = color('C5F277'); word(st); }],
    ['B', 'picture only (Night Platform before B7)', (st) => { const i = st.addImage(swatch('A4CFFF')); i.imageSize = new Size(W, H); }],
    ['C', 'picture behind + word (Saturday train card)', (st) => { st.backgroundImage = swatch('FFB45B'); word(st); }],
    ['D', 'word only (tap the word)', (st) => { word(st); }],
    ['E', 'colour only', (st) => { st.backgroundColor = color('D9A6E8'); st.addSpacer(); }],
    ['F', 'picture behind + same-colour dot (Night Platform ' + PD_BUILD + ')', (st) => {
      st.backgroundImage = swatch('82E8CB'); const d = st.addText('.'); d.font = Font.systemFont(8); d.textColor = color('82E8CB'); st.addSpacer(); }],
    ['G', 'faint 1.2% tint over widget picture (B5)', (st) => { st.backgroundColor = new Color(NP.paper, 0.012); st.addSpacer(); }],
  ];
  function word(st) { st.setPadding(0, 8, 0, 0); const t = st.addText('word'); t.font = Font.boldSystemFont(12); t.textColor = color(NP.ink); st.addSpacer(); }
  // Band G sits on the widget's own background picture, like Night Platform's zones.
  const bg = canvas(dim.width, dim.height); bg.setFillColor(color(NP.paper)); bg.fillRect(new Rect(0, 0, dim.width, dim.height));
  bg.setFillColor(color('FF8A80')); bg.fillRect(new Rect(padX, padY + 6 * (HEAD + H + GAP) + HEAD, W, H));
  w.backgroundImage = bg.getImage();
  for (const [letter, label, build] of bands) {
    const head = w.addStack(); head.size = new Size(W, HEAD); head.layoutHorizontally();
    const t = head.addText(letter + '  ' + label); t.font = Font.mediumSystemFont(9); t.textColor = color(NP.ink); t.lineLimit = 1; head.addSpacer();
    const st = w.addStack(); st.size = new Size(W, H); st.layoutHorizontally();
    st.url = runUrl('tapped=' + encodeURIComponent(letter + ': ' + label));
    build(st);
    w.addSpacer(GAP);
  }
  const note = w.addText('Tap the right end of each band. Build ' + PD_BUILD + '.'); note.font = Font.systemFont(9); note.textColor = color(NP.ink);
  w.addSpacer();
  return w;
}
async function run() {
  const settings = readSettings();
  let family = config.widgetFamily || 'large';
  if (config.runsInWidget && String(args.widgetParameter || '').trim().toLowerCase() === 'tapprobe') {
    Script.setWidget(tapProbeWidget()); Script.complete(); return;
  }
  if (!config.runsInWidget && !config.runsInAccessoryWidget) {
    if (args.queryParameters?.tapped) {
      await alertMessage('Tap received', args.queryParameters.tapped + '\n\niOS ' + Device.systemVersion() + ' · ' + Device.model() + ' · build ' + PD_BUILD);
      Script.complete(); return;
    }
    if (args.queryParameters?.open === 'menu') { await openMenu(settings); Script.complete(); return; }
    const action = args.queryParameters?.setup;
    if (action === 'train') { await setupTrain(settings); family = 'large'; }
    else if (action === 'air') { await setupAir(settings); family = 'large'; }
    else if (action === 'leverage') { await setupLeverage(); family = 'large'; }
    else family = await menu(settings);
    if (!family) { Script.complete(); return; }
  }
  const keys = chosenCards(family, args.widgetParameter);
  const needsLocation = (keys.includes('train') || keys.includes('weather')) && !settings.origin || keys.includes('air') && settings.airConsent && settings.airMode === 'auto';
  const locationPromise = needsLocation ? currentLocation(settings) : Promise.resolve({ value: settings.location, cached: true });
  const loaders = {
    sora: soraCard, spx: spxCard,
    train: async () => {
      const location = await locationPromise, travel = travelCard(settings, location);
      if (travel) return travel; // Travelling needs no MRT/timetable request at all.
      const [data, coordinates] = await Promise.all([
        settings.autoLocation || settings.origin ? loadTrainData().catch(() => null) : Promise.resolve(null),
        settings.autoLocation && !settings.origin ? loadStations().catch(() => null) : Promise.resolve(undefined),
      ]);
      return trainCard(settings, location, data, coordinates);
    },
    air: async () => airCard(settings, await locationPromise),
    weather: async () => weatherCard(await locationPromise),
    leverage: leverageCard,
  };
  const cards = await Promise.all(keys.map((key) => loaders[key]()));
  const widget = buildWidget(cards, family);
  widget.refreshAfterDate = new Date(now() + (keys.includes('train') || keys.includes('air') || keys.includes('spx') ? 20 * 60000 : 3 * PD.hour));
  if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget);
  else if (family === 'small') await widget.presentSmall();
  else if (family === 'medium') await widget.presentMedium();
  else await widget.presentLarge();
  Script.complete();
}

// The routing engine below reuses SG Last Train Home's graph, timetable, and
// backward scheduling implementation. Only the module wiring is adapted; source
// data remains fetched and validated separately. Upstream: https://github.com/kush0511/sg-last-train-home
// BEGIN ROUTING ENGINE

function makeTrainEngine(data) {
const STATION_BY_ID = new Map(data.stations.map(s => [s.id, s]));
const STATION_ID_BY_CODE = new Map(data.stations.flatMap(s => s.codes.map(c => [c, s.id])));
const SERVICE_PATTERNS = data.patterns;
const PATTERN_BY_ID = new Map(data.patterns.map(p => [p.id, p]));
const PUBLISHED_LAST_DEPARTURES = data.published;
const PUBLISHED_TIMETABLE_SOURCE_BY_PATTERN = {};
const TRANSFER_RULES = data.rules;
const PUBLIC_HOLIDAYS = data.holidays;
const SOURCE_BY_ID = new Map(data.patterns.map(p => [p.sourceId, {}]));
const DTL_LATE_OPEN_DATES = [];
const adjustmentsForDate = date => data.adjustments.filter(a => a.dates.includes(date));

// Adapted from lib/time.ts
const SERVICE_DAY_CUTOFF_HOUR = 4;











function addDaysIso(date        , days        )         {
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return [
    utc.getUTCFullYear(),
    String(utc.getUTCMonth() + 1).padStart(2, "0"),
    String(utc.getUTCDate()).padStart(2, "0")
  ].join("-");
}



function singaporeClockParts(now = new Date())   
               
               
                 
  {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute)
  };
}

function hasDeparturePassed(
  serviceDate        ,
  boardBy        ,
  now = new Date()
)          {
  const current = singaporeClockParts(now);
  const clockMinutes = current.hour * 60 + current.minute;
  if (serviceDate > current.date) return false;
  if (serviceDate === current.date) return boardBy <= clockMinutes;
  if (serviceDate === addDaysIso(current.date, -1) && current.hour < SERVICE_DAY_CUTOFF_HOUR) {
    return boardBy <= 24 * 60 + clockMinutes;
  }
  return true;
}


// Adapted from lib/calendar.ts

function getServiceDay(date        )             {
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    !date.match(/^\d{4}-\d{2}-\d{2}$/) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid service date: ${date}`);
  }

  const publicHoliday = PUBLIC_HOLIDAYS[date];
  const weekday = parsed.getUTCDay();
  const dayType = publicHoliday
    ? "sunday-public-holiday"
    : weekday === 0
      ? "sunday-public-holiday"
      : weekday === 6
        ? "saturday"
        : "weekday";

  return {
    date,
    dayType,
    publicHoliday,
    // Only the night before a holiday run starts is extended, not a holiday
    // followed by another holiday or its observed day.
    isPublicHolidayEve: !publicHoliday && Boolean(PUBLIC_HOLIDAYS[addDaysIso(date, 1)])
  };
}

/**
 * Operator public-holiday-eve tables take precedence over the ordinary day of
 * week, but only when that table has a published value for the service.
 */
function timetableCategoryForDate(date        )                    {
  const serviceDay = getServiceDay(date);
  return serviceDay.isPublicHolidayEve ? "public-holiday-eve" : serviceDay.dayType;
}


// Adapted from data/transfers.ts
function codePrefix(code        , pattern                )         {
  if (pattern.lineId === "CG") return "CG";
  if (code === "STC" || code.startsWith("SE") || code.startsWith("SW")) return "STC";
  if (code === "PTC" || code.startsWith("PE") || code.startsWith("PW")) return "PTC";
  return code.match(/^[A-Z]+/)?.[0] ?? code;
}

                          
                      
                   
                             
                       
                    
 

function lookupTransfer(
  stationIdValue        ,
  fromCode        ,
  toCode        ,
  fromPattern                ,
  toPattern                
)                 {
  if (fromPattern.lineId === toPattern.lineId) {
    return {
      walkMinutes: 0,
      sourceId: "same-line-pattern-change",
      directionSpecific: false,
      outOfSystem: false,
      fallback: false
    };
  }

  const from = codePrefix(fromCode, fromPattern);
  const to = codePrefix(toCode, toPattern);
  const match = TRANSFER_RULES.find(
    (candidate) =>
      candidate.stationId === stationIdValue &&
      candidate.fromCodePrefix === from &&
      candidate.toCodePrefix === to
  );

  if (match) {
    return {
      walkMinutes: match.walkMinutes,
      sourceId: match.sourceId,
      directionSpecific: match.directionSpecific,
      outOfSystem: Boolean(match.outOfSystem),
      fallback: false
    };
  }

  return {
    walkMinutes: 6,
    sourceId: "fallback-transfer-model",
    directionSpecific: false,
    outOfSystem: false,
    fallback: true
  };
}


// Adapted from lib/graph.ts
                       
                    
                           
                     
                           
                       
                           
               
 

function allowsSameLinePatternChange(fromPatternId        , toPatternId        )          {
  const pair = `${fromPatternId}>${toPatternId}`;
  return (
    (pair.includes("CC_SPUR_") && pair.includes("CC_LOOP_")) ||
    (pair.includes("CC_LOOP_") && pair.includes("CC_SPUR_")) ||
    (pair.includes("BP_TRUNK_") && pair.includes("BP_LOOP_")) ||
    (pair.includes("BP_LOOP_") && pair.includes("BP_TRUNK_"))
  );
}

function activePatternIds(date        )              {
  const disabled = new Set(
    adjustmentsForDate(date).flatMap((adjustment) => adjustment.disabledPatternIds ?? [])
  );
  return new Set(
    SERVICE_PATTERNS.filter((pattern) => !disabled.has(pattern.id)).map((pattern) => pattern.id)
  );
}

function buildAdjacency(
  date        ,
  allowedPatternIds                      
)                           {
  const active = activePatternIds(date);
  const adjacency = new Map                     ();

  for (const pattern of SERVICE_PATTERNS) {
    if (!active.has(pattern.id) || (allowedPatternIds && !allowedPatternIds.has(pattern.id))) {
      continue;
    }
    const edgeCount = pattern.circular ? pattern.stops.length : pattern.stops.length - 1;
    for (let index = 0; index < edgeCount; index += 1) {
      const fromCode = pattern.stops[index];
      const toCode = pattern.stops[(index + 1) % pattern.stops.length];
      const fromStationId = STATION_ID_BY_CODE.get(fromCode);
      const toStationId = STATION_ID_BY_CODE.get(toCode);
      if (!fromStationId || !toStationId) {
        throw new Error(`Pattern ${pattern.id} refers to an unknown stop`);
      }
      const edge            = {
        fromStationId,
        toStationId,
        fromCode,
        toCode,
        patternId: pattern.id,
        minutes: pattern.segmentMinutes[index]
      };
      const outgoing = adjacency.get(fromStationId) ?? [];
      outgoing.push(edge);
      adjacency.set(fromStationId, outgoing);
    }
  }

  return adjacency;
}

function compressRides(edges             )            {
  const rides            = [];
  for (const edge of edges) {
    const current = rides.at(-1);
    if (current?.patternId === edge.patternId) {
      current.toStationId = edge.toStationId;
      current.toCode = edge.toCode;
      current.stopCodes.push(edge.toCode);
      current.rideMinutes += edge.minutes;
    } else {
      rides.push({
        patternId: edge.patternId,
        fromStationId: edge.fromStationId,
        toStationId: edge.toStationId,
        fromCode: edge.fromCode,
        toCode: edge.toCode,
        stopCodes: [edge.fromCode, edge.toCode],
        rideMinutes: edge.minutes
      });
    }
  }
  return rides;
}

function boardingCode(edges) {
  const patternId = edges.at(-1).patternId;
  let index = edges.length - 1;
  while (index > 0 && edges[index - 1].patternId === patternId) index -= 1;
  return edges[index].fromCode;
}

function routeSignature(rides           )         {
  return rides
    .map((ride) => `${ride.patternId}:${ride.fromCode}>${ride.toCode}`)
    .join("|");
}

function findRouteCandidates(
  originStationId        ,
  destinationStationId        ,
  date        ,
  bufferMinutes        ,
  limit = 32,
  allowedPatternIds                      
)                   {
  if (originStationId === destinationStationId) return [];
  const adjacency = buildAdjacency(date, allowedPatternIds);
  const queue                = [
    {
      stationId: originStationId,
      patternId: null,
      edges: [],
      transfers: [],
      visited: new Set([originStationId]),
      usedLineIds: new Set(),
      cost: 0
    }
  ];
  const candidates                   = [];
  const signatures = new Set        ();
  const best = new Map                ();
  let expanded = 0;
  let shortestCandidateCost = Number.POSITIVE_INFINITY;

  while (queue.length && candidates.length < limit && expanded < 20_000) {
    queue.sort((a, b) => a.cost - b.cost);
    const state = queue.shift() ;
    expanded += 1;
    if (
      candidates.length >= 12 &&
      Number.isFinite(shortestCandidateCost) &&
      state.cost > shortestCandidateCost + 45
    ) {
      break;
    }

    if (state.stationId === destinationStationId) {
      const rides = compressRides(state.edges);
      const signature = routeSignature(rides);
      if (!signatures.has(signature)) {
        signatures.add(signature);
        candidates.push({
          signature,
          rides,
          transfers: state.transfers,
          totalRideMinutes: rides.reduce((sum, ride) => sum + ride.rideMinutes, 0),
          totalTransferMinutes: state.transfers.reduce(
            (sum, transfer) => sum + transfer.walkMinutes + transfer.bufferMinutes,
            0
          )
        });
        shortestCandidateCost = Math.min(shortestCandidateCost, state.cost);
      }
      continue;
    }

    for (const edge of adjacency.get(state.stationId) ?? []) {
      if (state.visited.has(edge.toStationId)) continue;
      const changesPattern = state.patternId !== null && state.patternId !== edge.patternId;
      if (changesPattern && state.transfers.length >= 4) continue;

      let transfer                         ;
      let transferCost = 0;
      if (changesPattern) {
        const previousEdge = state.edges.at(-1) ;
        const previousPattern = PATTERN_BY_ID.get(previousEdge.patternId) ;
        const nextPattern = PATTERN_BY_ID.get(edge.patternId) ;
        if (
          previousPattern.lineId === nextPattern.lineId &&
          !allowsSameLinePatternChange(previousPattern.id, nextPattern.id)
        ) {
          continue;
        }
        if (
          previousPattern.lineId !== nextPattern.lineId &&
          state.usedLineIds.has(nextPattern.lineId)
        ) {
          continue;
        }
        const lookup = lookupTransfer(
          state.stationId,
          previousEdge.toCode,
          edge.fromCode,
          previousPattern,
          nextPattern
        );
        transfer = {
          stationId: state.stationId,
          fromPatternId: previousPattern.id,
          toPatternId: nextPattern.id,
          walkMinutes: lookup.walkMinutes,
          bufferMinutes,
          sourceId: lookup.sourceId,
          directionSpecific: lookup.directionSpecific,
          outOfSystem: lookup.outOfSystem
        };
        transferCost = lookup.walkMinutes + bufferMinutes + (lookup.outOfSystem ? 4 : 0);
      }

      const newTransfers = transfer ? [...state.transfers, transfer] : state.transfers;
      const edgeLineId = PATTERN_BY_ID.get(edge.patternId) .lineId;
      const newUsedLineIds = new Set(state.usedLineIds);
      newUsedLineIds.add(edgeLineId);
      const newCost = state.cost + edge.minutes + transferCost;
      // Routes on the same ride only compete if they boarded it at the same stop.
      const boardedAt = changesPattern || state.patternId === null
        ? edge.fromCode
        : boardingCode(state.edges);
      const key = `${edge.toStationId}|${edge.patternId}|${newTransfers.length}|${boardedAt}`;
      const previousBest = best.get(key);
      if (previousBest != null && newCost > previousBest + 18) continue;
      if (previousBest == null || newCost < previousBest) best.set(key, newCost);

      queue.push({
        stationId: edge.toStationId,
        patternId: edge.patternId,
        edges: [...state.edges, edge],
        transfers: newTransfers,
        visited: new Set([...state.visited, edge.toStationId]),
        usedLineIds: newUsedLineIds,
        cost: newCost
      });
    }
  }

  return candidates;
}


// Adapted from lib/schedule.ts
                         
                
                         
                   
               
 

function cumulativeMinutes(pattern                , code        )         {
  const index = pattern.stops.indexOf(code);
  if (index < 0) throw new Error(`${code} is not served by ${pattern.id}`);
  return pattern.segmentMinutes.slice(0, index).reduce((sum, value) => sum + value, 0);
}

function remainingMinutes(pattern                , code        )         {
  const index = pattern.stops.indexOf(code);
  if (index < 0) throw new Error(`${code} is not served by ${pattern.id}`);
  if (pattern.circular) return 0;
  return pattern.segmentMinutes.slice(index).reduce((sum, value) => sum + value, 0);
}

function lastDepartureFor(
  pattern                ,
  code        ,
  date        ,
  nextPatternId
)                {
  let value        ;
  let confidence            ;
  let note        ;
  const category = timetableCategoryForDate(date);
  const ordinaryCategory = getServiceDay(date).dayType;
  // Connection-specific tables ("pattern>nextPattern") win over the plain one.
  const lookup = (key) => {
    if (!key) return undefined;
    const table = PUBLISHED_LAST_DEPARTURES[key];
    if (table?.[category]?.[code] != null) return { value: table[category][code], category };
    if (table?.[ordinaryCategory]?.[code] != null) return { value: table[ordinaryCategory][code], category: ordinaryCategory };
    return undefined;
  };
  const published = lookup(nextPatternId && `${pattern.id}>${nextPatternId}`) ?? lookup(pattern.id);
  const publishedForCategory = published?.value;

  if (published != null) {
    value = published.value;
    confidence = "exact";
    note = `Operator-published ${published.category.replaceAll("-", " ")} station cutoff`;
  } else if (pattern.exactLastByStop?.[code] != null) {
    value = pattern.exactLastByStop[code];
    confidence = "exact";
    note = "Operator-published station cutoff";
  } else if (pattern.estimatedOriginLast != null) {
    value = pattern.estimatedOriginLast + cumulativeMinutes(pattern, code);
    confidence = "estimated";
    note = "Conservative service-horizon estimate";
  } else {
    throw new Error(`No last-departure data for ${pattern.id} at ${code}`);
  }

  for (const adjustment of adjustmentsForDate(date)) {
    const anchor = adjustment.anchorOverrides?.[pattern.id];
    if (anchor) {
      const anchorOffset = cumulativeMinutes(pattern, anchor.code);
      value = anchor.lastDeparture + cumulativeMinutes(pattern, code) - anchorOffset;
      confidence = code === anchor.code ? "exact" : "estimated";
      note =
        code === anchor.code
          ? "Published special-service departure anchor"
          : "Estimate propagated from a published special-service anchor";
    }
    if (adjustment.affectedLine === pattern.lineId && adjustment.closeBy != null) {
      value = Math.min(value, adjustment.closeBy - remainingMinutes(pattern, code));
      confidence = "estimated";
      note = "Conservative station estimate for an announced early line closure";
    }
  }

  return {
    value,
    confidence,
    sourceId:
      publishedForCategory != null
        ? (PUBLISHED_TIMETABLE_SOURCE_BY_PATTERN[pattern.id] ?? pattern.sourceId)
        : pattern.sourceId,
    note
  };
}


// Adapted from lib/routing.ts
function scheduleRouteCandidate(
  route                ,
  originId        ,
  destinationId        ,
  date        
)                       {
  const scheduled = new Array               (route.rides.length);
  const evidence                     = [];
  const warnings = new Set        ();
  let nextDeparture = Number.POSITIVE_INFINITY;

  for (let index = route.rides.length - 1; index >= 0; index -= 1) {
    const ride = route.rides[index];
    const pattern = PATTERN_BY_ID.get(ride.patternId);
    if (!pattern) throw new Error(`Unknown pattern: ${ride.patternId}`);
    const last = lastDepartureFor(pattern, ride.fromCode, date, route.rides[index + 1]?.patternId);
    let departure = last.value;
    let steppedBackByMinutes = 0;

    if (Number.isFinite(nextDeparture)) {
      const transfer = route.transfers[index];
      if (!transfer) return null;
      const latestArrival =
        nextDeparture - transfer.walkMinutes - transfer.bufferMinutes;
      const departureCap = latestArrival - ride.rideMinutes;
      if (departure > departureCap) {
        const intervals = Math.ceil(
          (departure - departureCap) / pattern.lateHeadwayMinutes
        );
        steppedBackByMinutes = intervals * pattern.lateHeadwayMinutes;
        departure -= steppedBackByMinutes;
        warnings.add(
          `${pattern.label}: stepped back ${steppedBackByMinutes} min using a conservative ${pattern.lateHeadwayMinutes}-min late headway.`
        );
      }
    }

    const arrival = departure + ride.rideMinutes;
    if (departure < 5 * 60 || arrival > 29 * 60) return null;

    const rideConfidence             =
      last.confidence === "exact" && steppedBackByMinutes === 0 ? "exact" : "estimated";
    scheduled[index] = {
      ...ride,
      departure,
      arrival,
      publishedLastDeparture: last.value,
      steppedBackByMinutes,
      confidence: rideConfidence,
      scheduleNote: last.note
    };
    evidence.push({
      sourceId: last.sourceId,
      statement: `${pattern.label} towards ${pattern.destination}: ${last.note.toLowerCase()}.`,
      confidence: rideConfidence
    });
    nextDeparture = departure;
  }

  for (const transfer of route.transfers) {
    const station = STATION_BY_ID.get(transfer.stationId) ;
    if (SOURCE_BY_ID.has(transfer.sourceId)) {
      evidence.push({
        sourceId: transfer.sourceId,
        statement: `${station.name}: ${transfer.walkMinutes}-minute interchange walking estimate.`,
        confidence: "estimated"
      });
    }
    if (transfer.sourceId === "fallback-transfer-model") {
      warnings.add(
        `${station.name}: no direction-specific interchange measurement; using a conservative 6-min walk.`
      );
    } else if (transfer.directionSpecific) {
      warnings.add(
        `${station.name}: ${transfer.walkMinutes}-min direction-specific walking estimate, plus your buffer.`
      );
    }
    if (transfer.outOfSystem) {
      warnings.add(
        `${station.name}: this interchange may require tapping out and back in; allow extra time and check fare-gate access.`
      );
    }
  }

  for (const adjustment of adjustmentsForDate(date)) {
    const usedPatterns = new Set(route.rides.map((ride) => ride.patternId));
    const affectsRoute =
      adjustment.affectedLine === "multiple"
        ? Object.keys(adjustment.anchorOverrides ?? {}).some((id) => usedPatterns.has(id))
        : route.rides.some(
            (ride) => PATTERN_BY_ID.get(ride.patternId)?.lineId === adjustment.affectedLine
          );
    if (affectsRoute) warnings.add(adjustment.note);
  }

  const exact =
    scheduled.length === 1 &&
    scheduled[0].confidence === "exact" &&
    route.transfers.length === 0;
  if (!exact) {
    warnings.add(
      "This is a cautious planning estimate, not a guaranteed connection. Arrive earlier when the trip matters."
    );
  }

  const origin = STATION_BY_ID.get(originId);
  const destination = STATION_BY_ID.get(destinationId);
  if (!origin || !destination) return null;

  const uniqueEvidence = [...new Map(evidence.map((item) => [item.sourceId, item])).values()];
  for (const item of uniqueEvidence) {
    if (!SOURCE_BY_ID.has(item.sourceId) && !item.sourceId.startsWith("model-")) {
      warnings.add(`Source metadata is incomplete for ${item.sourceId}.`);
    }
  }

  return {
    origin,
    destination,
    serviceDay: getServiceDay(date),
    boardBy: scheduled[0].departure,
    arriveBy: scheduled.at(-1) .arrival,
    confidence: exact ? "exact" : "estimated",
    confidenceLabel: exact
      ? "Exact last scheduled train"
      : "Estimated safe board-by time",
    rides: scheduled,
    transfers: route.transfers,
    warnings: [...warnings],
    evidence: uniqueEvidence,
    totalRideMinutes: route.totalRideMinutes,
    totalTransferMinutes: route.totalTransferMinutes,
    signature: route.signature
  };
}

function compareResults(a               , b               )         {
  const departureDifference = b.boardBy - a.boardBy;
  if (Math.abs(departureDifference) > 2) return departureDifference;
  if (a.transfers.length !== b.transfers.length) {
    return a.transfers.length - b.transfers.length;
  }
  const aDuration = a.arriveBy - a.boardBy;
  const bDuration = b.arriveBy - b.boardBy;
  if (aDuration !== bDuration) return aDuration - bDuration;
  if (a.confidence !== b.confidence) return a.confidence === "exact" ? -1 : 1;
  return 0;
}

                            
                   
                        
               
                         
                                            
 

function calculateLastTrain({
  originId,
  destinationId,
  date,
  bufferMinutes = 3,
  availablePatternIds
}                  )                    {
  if (!STATION_BY_ID.has(originId) || !STATION_BY_ID.has(destinationId)) {
    return {
      recommended: null,
      alternatives: [],
      notices: [],
      error: "Choose a valid origin and destination station."
    };
  }
  if (originId === destinationId) {
    return {
      recommended: null,
      alternatives: [],
      notices: [],
      error: "Origin and destination must be different stations."
    };
  }
  if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0 || bufferMinutes > 15) {
    return {
      recommended: null,
      alternatives: [],
      notices: [],
      error: "Connection buffer must be a whole number from 0 to 15 minutes."
    };
  }

  let serviceDay;
  try {
    serviceDay = getServiceDay(date);
  } catch (error) {
    return {
      recommended: null,
      alternatives: [],
      notices: [],
      error: error instanceof Error ? error.message : "Invalid service date."
    };
  }

  const routes = findRouteCandidates(
    originId,
    destinationId,
    date,
    bufferMinutes,
    32,
    availablePatternIds
  );
  const shortestRouteMinutes = Math.min(
    ...routes.map((route) => route.totalRideMinutes + route.totalTransferMinutes)
  );
  const detourAllowance = Math.max(20, Math.ceil(shortestRouteMinutes * 0.35));
  const plausibleRoutes = routes.filter(
    (route) =>
      route.totalRideMinutes + route.totalTransferMinutes <=
      shortestRouteMinutes + detourAllowance
  );
  const scheduled = plausibleRoutes
    .map((route) => scheduleRouteCandidate(route, originId, destinationId, date))
    .filter((result)                          => result !== null)
    .sort(compareResults);

  const deduplicated                  = [];
  const seenLineJourneys = new Set        ();
  for (const result of scheduled) {
    const lineJourney = result.rides.map((ride) => ride.patternId).join(">");
    if (seenLineJourneys.has(lineJourney)) continue;
    seenLineJourneys.add(lineJourney);
    deduplicated.push(result);
  }

  const notices = adjustmentsForDate(date).map((adjustment) => adjustment.note);
  if (DTL_LATE_OPEN_DATES.includes(date)) {
    notices.push(
      "Downtown Line service starts at about 8:30 AM today. This does not normally change last-train times, but it is shown for service-day completeness."
    );
  }
  if (serviceDay.publicHoliday) {
    notices.push(`${serviceDay.publicHoliday}: Sunday/public-holiday service day.`);
  } else if (serviceDay.isPublicHolidayEve) {
    notices.push("Public-holiday eve. Only explicitly published extensions are applied.");
  }

  return {
    recommended: deduplicated[0] ?? null,
    alternatives: deduplicated.slice(1, 3),
    notices,
    error: deduplicated.length
      ? undefined
      : "No through journey was found in the active service graph. Try an earlier trip or another destination."
  };
}


return { calculateLastTrain, hasDeparturePassed };
}
// END ROUTING ENGINE

/*
MIT License

Copyright (c) 2026 Kushal

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

await run();
