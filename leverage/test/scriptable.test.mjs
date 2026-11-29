import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { DAILY, HISTORY, SEND_OK, IN_PROGRESS, BAD_TOKEN } from "./fixtures.mjs";
import { scriptableEnv, loadModule } from "./scriptable-env.mjs";

execFileSync(process.execPath, [new URL("../../scripts/build-leverage-module.mjs", import.meta.url).pathname]);

const KEYS = { "pocket-desk.leverage.flex-token": "tok-123", "pocket-desk.leverage.daily-query": "111", "pocket-desk.leverage.history-query": "222" };
const yahoo = { ABC: { "2026-01-05": 100 } };
const T0 = Date.parse("2026-01-06T00:00:00Z");

test("no token → setup, no network", async () => {
  const s = scriptableEnv();
  const lev = loadModule(s.env).createLeverage(s.env);
  const out = await lev.load();
  assert.equal(out.setup, true);
  assert.equal(s.calls.length, 0);
});

test("daily: still generating → pending, resumed on the next run without a new request", async () => {
  let t = T0;
  const s = scriptableEnv({ flex: [SEND_OK, IN_PROGRESS, IN_PROGRESS], keychain: KEYS, yahoo });
  const lev = loadModule(s.env).createLeverage({ ...s.env, now: () => t });
  const first = await lev.load({ polls: 2 });
  assert.equal(first.pending, true);
  assert.equal(first.summary, null);
  assert.match(s.calls[0], /SendRequest\?t=tok-123&q=111&v=3/);

  t += 15 * 60000;
  s.flex.push(DAILY);
  const second = await lev.load();
  assert.ok(!s.calls.slice(3).some((u) => u.includes("SendRequest")), "reuses the reference code");
  assert.equal(second.pending, false);
  assert.equal(second.summary.asOf, "2026-01-05");
  assert.ok(second.summary.gross > 0);

  // Fresh data → no network for the next 6 hours.
  const n = s.calls.length;
  t += 2 * 3600000;
  await lev.load();
  assert.equal(s.calls.length, n);

  const stored = readFileSync(join(s.dir, "pocket-desk-leverage.json"), "utf8");
  assert.ok(!stored.includes("tok-123"), "token never written to the file");
  assert.ok(!/"(nav|cash|quantity|position|markPrice|positionValue)"|"symbol"/.test(stored), "ratios only");
});

test("IBKR error is recorded, keeps old data, and backs off for an hour", async () => {
  let t = T0;
  const s = scriptableEnv({ flex: [BAD_TOKEN], keychain: KEYS });
  const lev = loadModule(s.env).createLeverage({ ...s.env, now: () => t });
  const out = await lev.load();
  assert.match(out.lastError.message, /1012.*expired/);
  t += 20 * 60000;
  await lev.load();
  assert.equal(s.calls.length, 1, "no retry within the hour");
});

test("history rebuild fills the file; a later daily point wins over a rebuilt one", async () => {
  const s = scriptableEnv({ flex: [SEND_OK, HISTORY], keychain: KEYS, yahoo: { SPY: { "2026-02-26": 675, "2026-02-27": 680, "2026-03-02": 690 }, NKE: { "2026-02-26": 31.5, "2026-02-27": 32.5 } } });
  const lev = loadModule(s.env).createLeverage({ ...s.env, now: () => T0 });
  const out = await lev.rebuildHistory();
  assert.equal(out.days, 3);
  assert.equal(out.withValue, 3);
  assert.equal(out.summary.asOf, "2026-03-02");
  assert.equal(out.summary.range1y.days, 3);
  assert.ok(out.summary.range1y.min <= out.summary.value && out.summary.value <= out.summary.range1y.max);

  const { mergePoints } = loadModule(s.env);
  const merged = mergePoints([{ date: "2026-03-02", gross: 2, net: 2, src: "d" }], [{ date: "2026-03-02", gross: 1, net: 1, src: "h" }]);
  assert.equal(merged[0].gross, 2);
});

test("unreadable history file is never overwritten", async () => {
  const s = scriptableEnv({ keychain: KEYS });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(s.dir, "pocket-desk-leverage.json"), "{not json");
  const lev = loadModule(s.env).createLeverage(s.env);
  await assert.rejects(lev.load());
  assert.equal(readFileSync(join(s.dir, "pocket-desk-leverage.json"), "utf8"), "{not json");
});
