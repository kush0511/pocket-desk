// Minimal Scriptable runtime for the bundled module: Request backed by canned
// responses, an in-memory Keychain, FileManager on a temp folder, instant Timer.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { yahooChart } from "./fixtures.mjs";

export const MODULE_PATH = new URL("../../public/scriptable/pocket-desk-leverage.js", import.meta.url);

/** @param flex Flex responses in call order; @param yahoo {SYMBOL: {date: close}} */
export function scriptableEnv({ flex = [], yahoo = {}, keychain = {}, dir = mkdtempSync(join(tmpdir(), "lev-")) } = {}) {
  const calls = [];
  const kc = { ...keychain };
  class Request {
    constructor(url) { this.url = url; this.headers = {}; }
    async loadString() {
      calls.push(this.url);
      if (this.url.includes("finance.yahoo.com")) {
        const sym = decodeURIComponent(this.url.match(/chart\/([^?]+)/)[1]);
        this.response = { statusCode: yahoo[sym] ? 200 : 404 };
        return JSON.stringify(yahoo[sym] ? yahooChart(yahoo[sym]) : {});
      }
      const next = flex.shift();
      if (next === undefined) throw new Error(`unexpected Flex call ${this.url}`);
      if (next instanceof Error) throw next;
      this.response = { statusCode: 200 };
      return next;
    }
  }
  const files = { documentsDirectory: () => dir, cacheDirectory: () => dir, joinPath: join, fileExists: existsSync,
    readString: (p) => readFileSync(p, "utf8"), writeString: (p, s) => writeFileSync(p, s), remove: (p) => rmSync(p),
    isFileStoredIniCloud: () => false, isFileDownloaded: () => true, downloadFileFromiCloud: async () => {} };
  const env = {
    Request,
    Keychain: { contains: (k) => k in kc, get: (k) => kc[k], set: (k, v) => { kc[k] = v; }, remove: (k) => { delete kc[k]; } },
    FileManager: { iCloud: () => files, local: () => files },
    Timer: { schedule: (ms, rep, cb) => setImmediate(cb) },
  };
  return { env, calls, kc, dir, flex };
}

/** Loads the bundled module the way Scriptable's importModule does. */
export function loadModule(env) {
  const scriptModule = { exports: {} };
  new Function("module", ...Object.keys(env), readFileSync(MODULE_PATH, "utf8"))(scriptModule, ...Object.values(env));
  return scriptModule.exports;
}
