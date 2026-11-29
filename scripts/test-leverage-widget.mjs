// Runs the IBKR leverage widget in a mocked Scriptable runtime, with importModule
// returning the real pocket-desk-leverage module (built from leverage/src) on a
// temp folder. Checks setup, every widget family, the net parameter, a live
// Flex round trip, and error handling.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { DAILY, SEND_OK, BAD_TOKEN } from "../leverage/test/fixtures.mjs";
import { scriptableEnv, loadModule } from "../leverage/test/scriptable-env.mjs";

execFileSync(process.execPath, [new URL("./build-leverage-module.mjs", import.meta.url).pathname]);
const FAMILIES = ["small", "medium", "large", "accessoryRectangular", "accessoryInline", "accessoryCircular"];
const code = readFileSync(new URL("../public/scriptable/ibkr-leverage-widget.js", import.meta.url), "utf8");
const KEYS = { "pocket-desk.leverage.flex-token": "tok", "pocket-desk.leverage.daily-query": "1", "pocket-desk.leverage.history-query": "2" };
const NOW = Date.parse("2026-11-28T00:00:00Z");

// A year of synthetic history drifting from 1.3× to 1.84×.
function seed(dir) {
  const points = [];
  for (let i = 0; i <= 365; i++) {
    const date = new Date(Date.parse("2025-11-27T00:00:00Z") + i * 864e5).toISOString().slice(0, 10);
    if ([0, 6].includes(new Date(date).getUTCDay())) continue;
    const g = Math.round((1.3 + (0.54 * i) / 365 + 0.05 * Math.sin(i / 9)) * 1e4) / 1e4;
    points.push({ date, gross: g, net: g, est: false, src: "h", groups: [
      { name: "S&P 500", pctNav: g * 0.71 }, { name: "Berkshire", pctNav: g * 0.2 }, { name: "Alphabet", pctNav: g * 0.04 },
      { name: "MSFT", pctNav: g * 0.03 }, { name: "AMZN", pctNav: g * 0.015 }, { name: "NKE", pctNav: g * 0.005 }] });
  }
  points.at(-1).gross = 1.844;
  points.at(-1).net = 1.844;
  writeFileSync(join(dir, "pocket-desk-leverage.json"), JSON.stringify({ version: 1, points, lastSuccessAt: NOW - 3600000 }));
}

function makeRuntime({ family, parameter = "", lev }) {
  const texts = [];
  let result = null;
  class Stack {
    addText(t) { const o = { text: String(t), centerAlignText() {} }; texts.push(o.text); return o; }
    addStack() { return new Stack(); }
    addImage(img) { if (!img?.drawn) throw new Error("image not drawn"); return {}; }
    addSpacer() {} setPadding() {} layoutHorizontally() {} layoutVertically() {} centerAlignContent() {} bottomAlignContent() {}
  }
  class ListWidget extends Stack {}
  const finite = (...n) => { if (!n.every(Number.isFinite)) throw new Error(`NaN in drawing: ${n}`); };
  class DrawContext {
    fillRect(r) { finite(r.x, r.y, r.w, r.h); }
    fillEllipse(r) { finite(r.x, r.y, r.w, r.h); }
    addPath(p) { p.points.forEach((pt) => finite(pt.x, pt.y)); }
    setFillColor() {} setStrokeColor() {} setLineWidth() {} strokePath() {} fillPath() {}
    getImage() { return { drawn: true }; }
  }
  class Path { constructor() { this.points = []; } move(p) { this.points.push(p); } addLine(p) { this.points.push(p); } closeSubpath() {} }
  const mod = loadModule(lev.env);
  const env = {
    ListWidget, DrawContext, Path,
    importModule: () => ({ createLeverage: () => mod.createLeverage({ ...lev.env, now: () => NOW }) }),
    Color: Object.assign(function Color(hex) { this.hex = hex; }, { white: () => ({}) }),
    Font: new Proxy({}, { get: () => () => ({}) }),
    Point: function Point(x, y) { this.x = x; this.y = y; },
    Size: function Size(w, h) { this.w = w; this.h = h; },
    Rect: function Rect(x, y, w, h) { Object.assign(this, { x, y, w, h }); },
    LinearGradient: function LinearGradient() {},
    Alert: function Alert() { throw new Error("Alert must not appear inside a widget"); },
    config: { widgetFamily: family, runsInWidget: true, runsInAccessoryWidget: family.startsWith("accessory") },
    args: { widgetParameter: parameter },
    Script: { setWidget: (w) => { result = w; }, complete() {} },
  };
  return { env, texts, getResult: () => result };
}
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
async function runWidget(opts) {
  const rt = makeRuntime(opts);
  await new AsyncFunction(...Object.keys(rt.env), code)(...Object.values(rt.env));
  assert.ok(rt.getResult(), "widget set");
  return rt.texts.join(" | ");
}

{
  const lev = scriptableEnv();
  assert.match(await runWidget({ family: "medium", lev }), /Setup needed/);
  assert.equal(lev.calls.length, 0);
  console.log("ok   setup prompt without a Flex token, no network");
}
{
  const lev = scriptableEnv({ keychain: KEYS });
  seed(lev.dir);
  for (const family of FAMILIES) {
    for (const parameter of ["", "net"]) {
      const r = await runWidget({ family, parameter, lev });
      assert.ok(!/NaN|undefined|unavailable|Setup needed/.test(r), `${family}: ${r}`);
      assert.match(r, /1\.84/);
      console.log(`ok   ${family} ${parameter || "-"}\n     ${r}`);
    }
  }
  assert.equal(lev.calls.length, 0, "fresh file → no network");
  const large = await runWidget({ family: "large", lev });
  assert.match(large, /S&P 500 \| 13\d%/);
}
{
  const lev = scriptableEnv({ keychain: KEYS, flex: [SEND_OK, DAILY], yahoo: { ABC: { "2026-01-05": 100 } } });
  const r = await runWidget({ family: "small", lev });
  assert.equal(lev.calls.filter((u) => u.includes("interactivebrokers")).length, 2);
  assert.match(r, /0\.96/);
  const stored = readFileSync(join(lev.dir, "pocket-desk-leverage.json"), "utf8");
  assert.ok(!stored.includes("tok"), "no token in the history file");
  console.log(`ok   empty history → Flex round trip in the widget\n     ${r}`);
}
{
  const lev = scriptableEnv({ keychain: KEYS, flex: [BAD_TOKEN] });
  assert.match(await runWidget({ family: "small", lev }), /Leverage unavailable.*1012/);
  console.log("ok   expired token → clear message");
}
console.log("\nAll leverage widget checks passed.");
