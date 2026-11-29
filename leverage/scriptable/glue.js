// ---------------------------------------------------------------------------
// Scriptable glue: Keychain settings, the Flex round trip, and the history file.
// Everything above this line is the shared leverage core (leverage/src/*.mjs).
// ---------------------------------------------------------------------------

const LEV_KEYS = {
  token: 'pocket-desk.leverage.flex-token',
  dailyQuery: 'pocket-desk.leverage.daily-query',
  historyQuery: 'pocket-desk.leverage.history-query',
};
const LEV_FILE = 'pocket-desk-leverage.json';
const LEV_HOUR = 3600000;
// Refetch when the last good statement is older than this; IBKR publishes one per business day.
const LEV_REFRESH_AFTER = 6 * LEV_HOUR;
// Between failed attempts.
const LEV_RETRY_AFTER = LEV_HOUR;
// IBKR keeps a generated statement available for a while; reuse its reference code.
const LEV_PENDING_TTL = 30 * 60000;

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- exported by the bundle (module.exports)
function createLeverage(env = {}) {
  const KC = env.Keychain || Keychain;
  const Req = env.Request || Request;
  const FM = env.FileManager || FileManager;
  const now = env.now || (() => Date.now());
  const sleep = env.sleep || ((ms) => new Promise((resolve) => Timer.schedule(ms, false, resolve)));
  const kc = (k) => (KC.contains(k) ? KC.get(k).trim() : '');

  // History lives in Scriptable's iCloud folder so it survives a reinstall; local if iCloud is off.
  let fm;
  try { fm = FM.iCloud(); fm.documentsDirectory(); } catch { fm = FM.local(); }
  const path = fm.joinPath(fm.documentsDirectory(), LEV_FILE);

  async function readState() {
    if (!fm.fileExists(path)) return { version: 1, points: [] };
    if (fm.isFileStoredIniCloud && fm.isFileStoredIniCloud(path) && !fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path);
    const state = JSON.parse(fm.readString(path)); // a read failure must never lead to overwriting history
    if (!state || !Array.isArray(state.points)) throw new Error('Leverage history file is malformed');
    return state;
  }
  const writeState = (state) => fm.writeString(path, JSON.stringify(state));

  async function get(url, timeout) {
    const r = new Req(url);
    r.timeoutInterval = timeout;
    r.headers = { 'User-Agent': 'pocket-desk/1.0' };
    const body = await r.loadString();
    const code = r.response && r.response.statusCode;
    if (code && (code < 200 || code >= 300)) throw new Error('HTTP ' + code);
    return body;
  }

  async function closesFor(job) {
    const out = {};
    for (const symbol of job.symbols) {
      try {
        const r = new Req(closesUrl(symbol, job.from, job.to));
        r.timeoutInterval = 15;
        r.headers = { 'User-Agent': 'Mozilla/5.0' };
        out[symbol] = parseCloses(JSON.parse(await r.loadString()));
      } catch { /* no close: that option's delta falls back to an estimate */ }
    }
    return out;
  }

  // Requests a statement (or resumes a pending one) and polls for it.
  // Returns { xml } when ready, or { pending } to resume on a later run.
  async function statement(queryId, token, pending, polls, waitMs) {
    const req = pending || parseSend(await get(sendUrl(token, queryId), 20));
    for (let i = 0; i < polls; i++) {
      if (i > 0 || !pending) await sleep(waitMs(i));
      const xml = parseStatementResponse(await get(statementUrl(req, token), 60));
      if (xml) return { xml };
    }
    return { pending: { ref: req.ref, base: req.base, at: pending ? pending.at : now() } };
  }

  function settings() {
    return { token: kc(LEV_KEYS.token), dailyQuery: kc(LEV_KEYS.dailyQuery), historyQuery: kc(LEV_KEYS.historyQuery) };
  }

  function view(state, key) {
    return {
      points: state.points,
      summary: summarize(state.points, key),
      lastSuccessAt: state.lastSuccessAt || null,
      rebuiltAt: state.rebuiltAt || null,
      lastError: state.lastError || null,
      pending: !!state.pending,
    };
  }

  /**
   * Stored history plus, when due, today's statement from IBKR.
   * @param opts.network false to only read the file
   * @param opts.key 'gross' (default) or 'net' for the summary
   * @param opts.polls how many times to ask IBKR for a generating statement (widgets: few)
   */
  async function load({ network = true, key = 'gross', polls = 3, force = false } = {}) {
    const s = settings();
    const state = await readState();
    if (!s.token || !s.dailyQuery) return { setup: true, ...view(state, key) };
    const t = now();
    const pendingLive = state.pending && t - state.pending.at < LEV_PENDING_TTL;
    const stale = !state.lastSuccessAt || t - state.lastSuccessAt > LEV_REFRESH_AFTER;
    const mayTry = !state.lastAttemptAt || t - state.lastAttemptAt > LEV_RETRY_AFTER;
    if (network && (force || pendingLive || (stale && mayTry))) {
      state.lastAttemptAt = t;
      try {
        const res = await statement(s.dailyQuery, s.token, pendingLive ? state.pending : null, polls, (i) => 2000 + 1500 * i);
        if (res.pending) state.pending = res.pending;
        else {
          const job = prepareDaily(res.xml);
          state.points = mergePoints(state.points, [finishDaily(job, await closesFor(job))]);
          state.lastSuccessAt = now();
          delete state.pending;
          delete state.lastError;
        }
      } catch (err) {
        delete state.pending;
        state.lastError = { at: now(), message: String((err && err.message) || err).slice(0, 200) };
      }
      writeState(state);
    }
    return view(state, key);
  }

  /** Rebuilds daily leverage from the history query (about a year). Run in the app, not a widget. */
  async function rebuildHistory({ key = 'gross' } = {}) {
    const s = settings();
    if (!s.token || !s.historyQuery) throw new Error('Set the Flex token and history query ID first');
    const state = await readState();
    const res = await statement(s.historyQuery, s.token, null, 30, (i) => Math.min(10000, 3000 + 1000 * i));
    if (res.pending) throw new Error('IBKR is still generating the statement. Try again in a few minutes.');
    const job = prepareHistory(res.xml);
    const rebuilt = finishHistory(job, await closesFor(job));
    state.points = mergePoints(state.points, rebuilt);
    state.rebuiltAt = now();
    writeState(state);
    return { days: rebuilt.length, withValue: rebuilt.filter((p) => p.gross !== null).length, from: job.from, to: job.to, ...view(state, key) };
  }

  /** In-app settings sheet. `AlertImpl` is Scriptable's Alert. */
  async function setup(AlertImpl = env.Alert || Alert) {
    for (;;) {
      const s = settings();
      const a = new AlertImpl();
      a.title = 'Portfolio leverage';
      a.message = 'IBKR Flex Web Service, read-only. Stored in this device\'s Keychain only.\n\n' +
        'Flex token: ' + (s.token ? 'saved' : 'not set') + '\nDaily query ID: ' + (s.dailyQuery || 'not set') +
        '\nHistory query ID: ' + (s.historyQuery || 'not set');
      ['Set Flex token', 'Set daily query ID', 'Set history query ID', 'Rebuild history (about a minute)', 'Fetch today\'s statement now'].forEach((x) => a.addAction(x));
      a.addDestructiveAction('Clear token and query IDs');
      a.addCancelAction('Done');
      const choice = await a.presentSheet();
      if (choice < 0) return;
      if (choice <= 2) {
        const k = [LEV_KEYS.token, LEV_KEYS.dailyQuery, LEV_KEYS.historyQuery][choice];
        const b = new AlertImpl();
        b.title = ['Flex token', 'Daily query ID', 'History query ID'][choice];
        b.message = choice === 0
          ? 'IBKR Client Portal → Performance & Reports → Flex Queries → Flex Web Service Configuration.'
          : 'The number shown next to the query under Activity Flex Query.';
        if (choice === 0) b.addSecureTextField('Paste token', ''); else b.addTextField('Query ID', kc(k));
        b.addAction('Save'); b.addCancelAction('Cancel');
        if (await b.presentAlert() < 0) continue;
        const value = b.textFieldValue(0).trim();
        if (value) KC.set(k, value);
      } else if (choice === 5) {
        Object.values(LEV_KEYS).forEach((k) => { if (KC.contains(k)) KC.remove(k); });
      } else {
        const r = new AlertImpl();
        try {
          if (choice === 3) {
            const out = await rebuildHistory();
            r.title = 'History rebuilt';
            r.message = out.withValue + ' of ' + out.days + ' days have leverage (' + out.from + ' to ' + out.to + ').' +
              (out.summary ? '\nLatest ' + out.summary.asOf + ': ' + out.summary.value.toFixed(2) + '×' : '');
          } else {
            const out = await load({ force: true, polls: 10 });
            r.title = out.lastError ? 'Fetch failed' : out.pending ? 'Still generating' : 'Updated';
            r.message = out.lastError ? out.lastError.message
              : out.pending ? 'IBKR is still preparing the statement; the widget will pick it up.'
              : out.summary ? out.summary.asOf + ': ' + out.summary.value.toFixed(2) + '×' : 'No leverage yet.';
          }
        } catch (err) { r.title = 'Failed'; r.message = String((err && err.message) || err); }
        r.addAction('OK');
        await r.presentAlert();
      }
    }
  }

  return { load, rebuildHistory, setup, settings, path };
}
