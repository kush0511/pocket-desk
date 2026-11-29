// Renders the large (Night Platform) widget offline to SVG for visual review.
// node scripts/render-large.mjs [out.svg] [--width=390 --height=844] [--origin=admiralty]
// Uses fixtures only; never contacts the network. Tap zones are outlined when --zones is passed.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const out = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) || resolve(root, 'large.svg');
const width = Number(arg('width', 390)), height = Number(arg('height', 844));
const source = readFileSync(resolve(root, 'public/scriptable/pocket-desk.js'), 'utf8');
const json = (p) => JSON.parse(readFileSync(resolve(root, p), 'utf8'));
const train = json('scripts/fixtures/pocket-train.json');
const NOW = Date.parse(arg('now', '2026-11-29T13:14:00Z'));
const index = { schemaVersion: 1, datasetVersion: '2026.07.29' };
const env1 = (payload) => ({ schemaVersion: 1, datasetVersion: index.datasetVersion, networkAsOf: train.date, payload });
const soraRows = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 28 + i));
  const on = 1.25 - i * 0.0057 + (i % 3 === 0 ? 0.02 : i % 2 ? -0.012 : 0.004);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()},${on.toFixed(4)},${(1.3 - i * 0.0004).toFixed(4)},${(1.25 - i * 0.00045).toFixed(4)}`;
});
const fixtures = {
  'pub?output=csv': `Date,SORA,1M,3M\n${soraRows.reverse().join('\n')}\n`,
  '/v8/finance/chart/': { chart: { error: { description: 'offline' } } },
  'valuation-data.json': { rows: [{ date: '2026-11-27', spx: 7807.24, eps: 406.12, pe: 19.22 }] },
  'data/index.json': index,
  [`network.v${index.datasetVersion}.json`]: env1({ stations: train.stations }),
  [`timetables.v${index.datasetVersion}.json`]: env1({ patterns: train.patterns, publishedLastDepartures: train.published, adjustments: train.adjustments }),
  [`transfers.v${index.datasetVersion}.json`]: env1({ rules: train.rules }),
  'public-holidays.json': { holidays: train.holidays },
  'sg-station-coordinates.json': json('public/data/sg-station-coordinates.json'),
  'twenty-four-hr-forecast': json('scripts/fixtures/nea-24h.json'),
};
const files = new Map([['/docs/pocket-desk/settings.json', JSON.stringify({
  origin: arg('origin', 'admiralty'), destination: 'lakeside', autoLocation: false,
  location: { latitude: 1.3443, longitude: 103.7209, checkedAt: NOW - 60000 },
})]]);
let result;
const setResult = (widget) => { result = widget; };
class Stack {
  constructor() { this.children = []; this.padding = [0, 0, 0, 0]; }
  addText(text) { const t = { kind: 'text', text, centerAlignText() {} }; this.children.push(t); return t; }
  addStack() { const s = new Stack(); this.children.push(s); return s; }
  addImage(image) { const i = { kind: 'image', image }; this.children.push(i); return i; }
  addSpacer(length) { this.children.push({ kind: 'spacer', length }); }
  setPadding(...p) { this.padding = p; }
  layoutVertically() { this.axis = 'v'; } layoutHorizontally() { this.axis = 'h'; }
  centerAlignContent() {} bottomAlignContent() {}
}
class ListWidget extends Stack { constructor() { super(); this.axis = 'v'; } async presentLarge() { setResult(this); } }
class Request {
  constructor(url) { this.url = url; this.response = { statusCode: 200 }; }
  async value() { const k = Object.keys(fixtures).find((key) => this.url.includes(key)); if (!k) throw new Error(`Unmocked ${this.url}`); return structuredClone(fixtures[k]); }
  loadJSON() { return this.value(); } loadString() { return this.value(); }
}
class Rect { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } }
class Path { constructor() { this.cmds = []; } addRoundedRect(rect, rx, ry) { this.cmds.push({ rect, rx, ry }); } move() {} addLine() {} closeSubpath() {} }
class DrawContext {
  constructor() { this.cmds = []; }
  setFillColor(c) { this.fill = c; } setStrokeColor() {} setFont() {} setTextColor() {} setTextAlignedCenter() {} setLineWidth() {}
  fillRect(r) { this.cmds.push(['rect', r, this.fill]); } fillEllipse(r) { this.cmds.push(['ellipse', r, this.fill]); }
  addPath(p) { this.path = p; } fillPath() { this.cmds.push(['path', this.path, this.fill]); } strokePath() {} drawTextInRect() {}
  getImage() { return { cmds: this.cmds, size: this.size }; }
}
const env = {
  ListWidget, Request, Rect, Path, DrawContext, Point: class { constructor(x, y) { this.x = x; this.y = y; } },
  Alert: class {}, Safari: {}, Timer: { schedule: () => ({ invalidate() {} }) },
  // Sample leverage: the real module needs IBKR, so the preview gets a fixed summary.
  importModule: () => ({ createLeverage: () => ({ load: async () => ({ points: [], summary: {
    asOf: '2026-11-27', gross: 1.84, net: 1.84, estimated: false, range1y: { min: 1.40, max: 1.87, days: 257 } } }) }) }),
  FileManager: { local: () => ({ documentsDirectory: () => '/docs', joinPath: (a, b) => `${a}/${b}`, fileExists: (p) => files.has(p), createDirectory: (p) => files.set(p, ''), readString: (p) => files.get(p), writeString: (p, s) => files.set(p, s) }) },
  Font: new Proxy({}, { get: () => (size) => ({ size }) }),
  Color: function Color(hex, alpha = 1) { this.hex = hex; this.alpha = alpha; },
  Size: function Size(w, h) { this.width = w; this.height = h; },
  Device: { screenSize: () => ({ width, height }) },
  Location: { setAccuracyToHundredMeters() {}, async current() { throw new Error('no location'); } },
  Script: { name: () => 'Pocket Desk', setWidget: (w) => { result = w; }, complete() {} },
  config: { widgetFamily: 'large', runsInWidget: true, runsInAccessoryWidget: false },
  args: { widgetParameter: '', queryParameters: {} },
  Date: class extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } },
};
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
await new AsyncFunction(...Object.keys(env), source)(...Object.values(env));
// Lay out the stack tree (fixed sizes only) and paint each image tile at its position.
const size = { width, height: 0 };
const [W, H] = (() => { const d = { '390x844': [338, 354], '430x932': [364, 382], '320x568': [292, 311], '440x956': [374, 394] }; return d[`${width}x${height}`] || [338, 354]; })();
size.width = W; size.height = H;
const fill = (c) => `#${c.hex}`;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges"><defs><clipPath id="w${W}"><rect width="${W}" height="${H}" rx="22"/></clipPath></defs><g clip-path="url(#w${W})"><rect width="${W}" height="${H}" fill="${fill(result.backgroundColor)}"/>`;
let commands = 0; const zones = [];
const paint = (image, x, y) => {
  for (const [kind, shape, c] of image.cmds) {
    commands++;
    if (kind === 'rect') svg += `<rect x="${x + shape.x}" y="${y + shape.y}" width="${shape.width}" height="${shape.height}" fill="${fill(c)}"/>`;
    else if (kind === 'path') for (const { rect, rx } of shape.cmds) svg += `<svg x="${x}" y="${y}" width="${image.size.width}" height="${image.size.height}" overflow="hidden"><rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="${rx}" fill="${fill(c)}"/></svg>`;
  }
};
const walk = (node, x, y) => {
  const [t, l] = node.padding || [0, 0]; let cx = x + l, cy = y + t;
  for (const child of node.children || []) {
    if (child.kind === 'image') { paint(child.image, cx, cy); continue; }
    const w = child.size?.width ?? 0, h = child.size?.height ?? 0;
    if (child.backgroundImage) paint(child.backgroundImage, cx, cy);
    if (child.url) zones.push([cx, cy, w, h]);
    walk(child, cx, cy);
    if (node.axis === 'h') cx += w; else cy += h;
  }
};
if (result.backgroundImage) paint(result.backgroundImage, 0, 0);
walk(result, 0, 0);
if (process.argv.includes('--zones')) for (const [x, y, w, h] of zones) svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#ff00aa" stroke-dasharray="3 2"/>`;
svg += '</g></svg>';
writeFileSync(out, svg);
console.log(`wrote ${out} (${size.width}×${size.height}, ${commands} draw commands, ${zones.length} tap zones)`);
