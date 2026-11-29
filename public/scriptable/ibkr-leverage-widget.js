// IBKR Portfolio Leverage — iPhone widget for Scriptable (https://scriptable.app)
// Computes leverage on the phone from IBKR Flex Queries (read-only) using the
// pocket-desk-leverage module, which must sit in the same Scriptable folder.
// Only ratios are stored: leverage, its history, and each underlying's exposure
// as a fraction of net liquidation, in pocket-desk-leverage.json (iCloud).
//
// SETUP (once, on the phone): run this script inside Scriptable and use the menu to
//   • enter the Flex token and the two query IDs (kept in the iOS Keychain only)
//   • rebuild history (downloads about a year of statements once)
//
// Widget parameter (optional): "net" shows net directional leverage instead of gross.
// Sizes: small, medium, large, and Lock Screen (rectangular, inline, circular).

const REFRESH_HOURS = 3;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GROUP_COLORS = ["#889fc6", "#b396b8", "#d6b17a", "#78b5aa", "#b6c78e", "#779a9a"];

const C = {
  bgTop: new Color("#2a2340"),
  bgBottom: new Color("#0e0b18"),
  text: new Color("#f1eef7"),
  dim: new Color("#f1eef7", 0.55),
  faint: new Color("#f1eef7", 0.35),
  grid: new Color("#f1eef7", 0.18),
  panel: new Color("#ffffff", 0.05),
  low: new Color("#78b5aa"),
  mid: new Color("#d6b17a"),
  high: new Color("#e08a8a"),
  live: new Color("#b6c78e"),
  stale: new Color("#fbbf24"),
};

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const leverage = () => importModule("pocket-desk-leverage").createLeverage();

async function loadData(mode, { force = false } = {}) {
  const out = await leverage().load({ key: mode, force, polls: config.runsInWidget || config.runsInAccessoryWidget ? 3 : 10 });
  if (out.setup) {
    const err = new Error("Open the script in Scriptable to enter the Flex token and query IDs.");
    err.setup = true;
    throw err;
  }
  if (!out.summary) {
    const err = new Error(out.lastError ? out.lastError.message : out.pending ? "IBKR is still preparing the statement." : "No leverage yet. Rebuild history from the in-app menu.");
    throw err;
  }
  return { data: out, offline: !!out.lastError };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const fmt = (n, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const lev = (x) => (x === null || x === undefined ? "—" : `${fmt(x)}×`);
const delta = (x) => (x === null || x === undefined ? "" : `${x > 0 ? "▲" : x < 0 ? "▼" : ""}${fmt(Math.abs(x))}×`);
const pct = (x) => `${x < 0 ? "−" : ""}${fmt(Math.abs(x) * 100, 0)}%`;
const shortDate = (iso) => {
  if (!iso) return "—";
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
};
const ageDays = (iso) => (iso ? Math.floor((Date.now() - Date.parse(`${iso}T00:00:00Z`)) / 86400000) : 99);
const levColor = (x) => (x === null || x === undefined ? C.dim : x < 1.25 ? C.low : x < 1.75 ? C.mid : C.high);

function addText(stack, str, font, color = C.text) {
  const t = stack.addText(str);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

function baseWidget() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom];
  g.locations = [0, 0.8];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
  w.setPadding(14, 14, 14, 14);
  return w;
}

function view(data, mode) {
  const n = data.summary;
  const key = mode === "net" ? "net" : "gross";
  return {
    asOf: n.asOf,
    value: n[key],
    other: mode === "net" ? n.gross : n.net,
    label: mode === "net" ? "net directional" : "gross exposure / NLV",
    otherLabel: mode === "net" ? "gross" : "net",
    change: n.change30d ? n.change30d.value : null,
    range: n.range1y,
    estimated: n.estimated,
    groups: n.groups || [],
    series: data.points
      .filter((p) => p.date >= n.range1y.from && Number.isFinite(p[key]))
      .map((p) => ({ date: p.date, v: p[key], groups: Object.fromEntries((p.groups || []).map((g) => [g.name, g.pctNav])) })),
  };
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

function newContext(width, height) {
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = false;
  dc.respectScreenScale = true;
  return dc;
}

function strokeLine(dc, pts, color, width) {
  if (pts.length < 2) return;
  const path = new Path();
  pts.forEach((p, i) => (i ? path.addLine(p) : path.move(p)));
  dc.addPath(path);
  dc.setStrokeColor(color);
  dc.setLineWidth(width);
  dc.strokePath();
}

// Leverage line over time with 1× and 2× guides.
function drawLevChart(series, width, height, { guides = true } = {}) {
  const dc = newContext(width, height);
  if (series.length < 2) return dc.getImage();
  const vals = series.map((p) => p.v);
  const min = Math.min(0.8, ...vals);
  const max = Math.max(2.1, ...vals);
  const pad = 3;
  const x = (i) => (i / (series.length - 1)) * width;
  const y = (v) => height - pad - ((v - min) / (max - min)) * (height - pad * 2);
  if (guides) {
    for (const g of [1, 2]) {
      dc.setFillColor(C.grid);
      dc.fillRect(new Rect(0, y(g) - 0.5, width, 1));
    }
  }
  strokeLine(dc, series.map((p, i) => new Point(x(i), y(p.v))), C.text, 1.8);
  const last = series[series.length - 1];
  dc.setFillColor(levColor(last.v));
  dc.fillEllipse(new Rect(width - 5, y(last.v) - 2.5, 5, 5));
  return dc.getImage();
}

// Stacked exposure by underlying (% of NLV): the top groups plus "Other".
function drawStack(series, names, width, height) {
  const dc = newContext(width, height);
  if (series.length < 2) return dc.getImage();
  const totals = series.map((p) => Object.values(p.groups).reduce((s, v) => s + Math.max(0, v), 0));
  const max = Math.max(2.1, ...totals);
  const x = (i) => (i / (series.length - 1)) * width;
  const y = (v) => height - (v / max) * height;
  let base = series.map(() => 0);
  [...names, "Other"].forEach((name, li) => {
    const vals = series.map((p) =>
      name === "Other"
        ? Object.entries(p.groups).filter(([k]) => !names.includes(k)).reduce((s, [, v]) => s + Math.max(0, v), 0)
        : Math.max(0, p.groups[name] || 0),
    );
    const top = base.map((b, i) => b + vals[i]);
    const path = new Path();
    top.forEach((v, i) => (i ? path.addLine(new Point(x(i), y(v))) : path.move(new Point(x(i), y(v)))));
    for (let i = base.length - 1; i >= 0; i--) path.addLine(new Point(x(i), y(base[i])));
    path.closeSubpath();
    dc.addPath(path);
    dc.setFillColor(new Color(name === "Other" ? "#8a8494" : GROUP_COLORS[li % GROUP_COLORS.length], 0.75));
    dc.fillPath();
    base = top;
  });
  for (const g of [1, 2]) {
    dc.setFillColor(C.grid);
    dc.fillRect(new Rect(0, y(g) - 0.5, width, 1));
  }
  return dc.getImage();
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

function header(stack, v, offline) {
  const row = stack.addStack();
  row.centerAlignContent();
  addText(row, "IBKR · LEVERAGE", Font.semiboldSystemFont(10), C.dim);
  row.addSpacer();
  addText(row, "●", Font.systemFont(8), offline || ageDays(v.asOf) > 4 ? C.stale : C.live);
}

function hero(stack, v, size) {
  const row = stack.addStack();
  row.bottomAlignContent();
  addText(row, v.value === null ? "—" : fmt(v.value), Font.boldRoundedSystemFont(size), levColor(v.value));
  addText(row, "×", Font.semiboldRoundedSystemFont(size * 0.6), C.dim);
  if (v.estimated) addText(row, " est", Font.mediumSystemFont(10), C.faint);
}

function changeLine(stack, v) {
  const row = stack.addStack();
  if (v.change !== null) {
    addText(row, delta(v.change), Font.semiboldSystemFont(11), v.change > 0 ? C.mid : C.low);
    addText(row, " 30d", Font.mediumSystemFont(11), C.dim);
  } else {
    addText(row, v.label, Font.mediumSystemFont(11), C.dim);
  }
}

function footer(stack, v, offline) {
  addText(stack, `${shortDate(v.asOf)} close${offline ? " · offline" : ""}`, Font.mediumSystemFont(10), C.faint);
}

function buildSmall(v, offline) {
  const w = baseWidget();
  header(w, v, offline);
  w.addSpacer(4);
  hero(w, v, 30);
  changeLine(w, v);
  w.addSpacer();
  const img = w.addImage(drawLevChart(v.series.slice(-90), 128, 30));
  img.imageSize = new Size(128, 30);
  w.addSpacer(4);
  footer(w, v, offline);
  return w;
}

function buildMedium(v, offline) {
  const w = baseWidget();
  const body = w.addStack();
  body.layoutHorizontally();
  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(118, 0);
  header(left, v, offline);
  left.addSpacer(4);
  hero(left, v, 28);
  changeLine(left, v);
  left.addSpacer();
  if (v.range) addText(left, `1Y ${fmt(v.range.min)}–${fmt(v.range.max)}×`, Font.mediumSystemFont(10), C.dim);
  addText(left, `${v.otherLabel} ${lev(v.other)}`, Font.mediumSystemFont(10), C.dim);
  footer(left, v, offline);
  body.addSpacer(10);
  const right = body.addStack();
  right.layoutVertically();
  right.backgroundColor = C.panel;
  right.cornerRadius = 12;
  right.setPadding(8, 8, 6, 8);
  const cap = right.addStack();
  addText(cap, "1Y", Font.mediumSystemFont(10), C.faint);
  cap.addSpacer();
  addText(cap, "guides 1× · 2×", Font.mediumSystemFont(9), C.faint);
  right.addSpacer(4);
  const img = right.addImage(drawLevChart(v.series, 172, 96));
  img.imageSize = new Size(172, 96);
  return w;
}

function buildLarge(v, offline) {
  const w = buildMedium(v, offline);
  w.addSpacer(12);
  addText(w, "EXPOSURE BY UNDERLYING · % OF NLV", Font.semiboldSystemFont(10), C.faint);
  w.addSpacer(4);
  const top = v.groups.filter((g) => g.pctNav > 0).slice(0, 4);
  const img = w.addImage(drawStack(v.series, top.map((g) => g.name), 300, 86));
  img.imageSize = new Size(300, 86);
  w.addSpacer(6);
  const rows = [...top];
  const rest = v.groups.filter((g) => !top.includes(g));
  if (rest.length) rows.push({ name: "Other", pctNav: rest.reduce((s, g) => s + g.pctNav, 0) });
  rows.forEach((g, i) => {
    const r = w.addStack();
    r.centerAlignContent();
    addText(r, "■ ", Font.systemFont(9), new Color(g.name === "Other" ? "#8a8494" : GROUP_COLORS[i % GROUP_COLORS.length]));
    addText(r, g.name, Font.semiboldSystemFont(11));
    r.addSpacer();
    addText(r, pct(g.pctNav), Font.regularMonospacedSystemFont(11), g.pctNav < 0 ? C.high : C.text);
  });
  return w;
}

function buildAccessory(v, family) {
  const w = new ListWidget();
  if (family === "accessoryInline") {
    w.addText(`Lev ${lev(v.value)} ${delta(v.change)}`.trim());
    return w;
  }
  if (family === "accessoryCircular") {
    w.addSpacer();
    const a = addText(w, "LEV", Font.semiboldSystemFont(10), Color.white());
    a.centerAlignText();
    const b = addText(w, v.value === null ? "—" : fmt(v.value), Font.boldRoundedSystemFont(17), Color.white());
    b.centerAlignText();
    w.addSpacer();
    return w;
  }
  addText(w, `IBKR leverage · ${shortDate(v.asOf)}`, Font.semiboldSystemFont(11), Color.white());
  addText(w, `${lev(v.value)}  ${delta(v.change)} 30d`, Font.boldRoundedSystemFont(16), Color.white());
  const img = w.addImage(drawLevChart(v.series.slice(-120), 150, 18, { guides: false }));
  img.imageSize = new Size(150, 18);
  return w;
}

function messageWidget(title, message, family) {
  if (family && family.startsWith("accessory")) {
    const w = new ListWidget();
    addText(w, title, Font.semiboldSystemFont(11), Color.white());
    return w;
  }
  const w = baseWidget();
  addText(w, "IBKR · LEVERAGE", Font.semiboldSystemFont(10), C.dim);
  w.addSpacer();
  addText(w, title, Font.semiboldSystemFont(13));
  w.addSpacer(4);
  const t = addText(w, message, Font.systemFont(10), C.faint);
  t.lineLimit = 4;
  w.addSpacer();
  return w;
}

async function run() {
  const inWidget = config.runsInWidget || config.runsInAccessoryWidget;
  if (!inWidget) {
    try {
      await leverage().setup();
    } catch (err) {
      const a = new Alert();
      a.title = "pocket-desk-leverage missing";
      a.message = `Copy pocket-desk-leverage.js into the Scriptable folder. ${err.message || err}`;
      a.addAction("OK");
      await a.presentAlert();
      return Script.complete();
    }
  }
  const family = config.widgetFamily ?? "medium";
  const mode = String(args.widgetParameter || "").trim().toLowerCase() === "net" ? "net" : "gross";
  let widget;
  try {
    const { data, offline } = await loadData(mode);
    const v = view(data, mode);
    if (family.startsWith("accessory")) widget = buildAccessory(v, family);
    else if (family === "small") widget = buildSmall(v, offline);
    else if (family === "large" || family === "extraLarge") widget = buildLarge(v, offline);
    else widget = buildMedium(v, offline);
  } catch (err) {
    widget = err.setup
      ? messageWidget("Setup needed", err.message, family)
      : messageWidget("Leverage unavailable", `${err.message || err}\nWill retry automatically.`, family);
  }
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_HOURS * 3600 * 1000);
  if (inWidget) Script.setWidget(widget);
  else if (family === "large") await widget.presentLarge();
  else await widget.presentMedium();
  Script.complete();
}

await run();
