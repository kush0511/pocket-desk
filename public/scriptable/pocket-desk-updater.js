// Pocket Desk Updater — Scriptable (https://scriptable.app)
// Paste this once as a script named "Pocket Desk Updater". After that, run it
// (or tap "Update now" on the Pocket Desk site, or ask Siri) to install the
// latest Pocket Desk and its leverage module over your current copies.
//
// It replaces script code only. Your settings (stations, air quality) live in
// Scriptable's documents folder and your leverage token and query IDs live in
// the iOS Keychain; neither is touched. The previous code is kept as a backup
// in Scriptable's local cache, and "Restore previous" puts it back.

const SITE = 'https://kush0511.github.io/pocket-desk/scriptable/';
const MAIN_MARKER = 'Pocket Desk / NIGHT SHIFT';
const LEVERAGE = 'pocket-desk-leverage';
const HEADER = '// Variables used by Scriptable.\n// These must be at the very top of the file. Do not edit.\n// icon-color: deep-gray; icon-glyph: magic;\n';
// Before the leverage changes, for comparing tap behaviour.
const PREVIOUS_COMMIT = 'c3c272c';
const RAW = 'https://raw.githubusercontent.com/kush0511/pocket-desk/';

const local = FileManager.local();
// Scripts live wherever this updater lives (iCloud Drive or on the device).
const fm = (() => {
  const icloud = (() => { try { return FileManager.iCloud(); } catch { return null; } })();
  return icloud && icloud.isFileStoredIniCloud(module.filename) ? icloud : local;
})();
const dir = fm.documentsDirectory();
const backupDir = local.joinPath(local.cacheDirectory(), 'pocket-desk-updater');

async function read(path) {
  if (fm.isFileStoredIniCloud(path) && !fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path);
  return fm.readString(path);
}

async function fetchCode(url) {
  const r = new Request(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now()); // skip stale caches
  r.timeoutInterval = 30;
  const code = await r.loadString();
  const status = r.response && r.response.statusCode;
  if (status && status !== 200) throw new Error('HTTP ' + status + ' for ' + url);
  // Compile without running, so a broken download never replaces a working script.
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  new AsyncFunction(code);
  return code;
}

// Every installed copy of Pocket Desk, found by its banner, whatever it's named.
async function installedMain() {
  const self = local.fileName(module.filename, true);
  const out = [];
  for (const name of fm.listContents(dir)) {
    if (!name.endsWith('.js') || name === self || name === LEVERAGE + '.js') continue;
    const path = fm.joinPath(dir, name);
    if ((await read(path)).includes(MAIN_MARKER)) out.push(path);
  }
  return out;
}

function backup(path, code) {
  if (!local.fileExists(backupDir)) local.createDirectory(backupDir, true);
  local.writeString(local.joinPath(backupDir, fm.fileName(path, true)), code);
}

async function install(mainCode, leverageCode) {
  let targets = await installedMain();
  if (!targets.length) targets = [fm.joinPath(dir, 'Pocket Desk.js')];
  for (const path of targets) {
    const old = fm.fileExists(path) ? await read(path) : null;
    if (old) backup(path, old);
    // Keep the file's own icon/colour header if it has one.
    const header = old && old.startsWith('// Variables used by Scriptable.') ? old.split('\n').slice(0, 3).join('\n') + '\n' : HEADER;
    fm.writeString(path, header + mainCode.replace(/^\/\/ Variables used by Scriptable\.\n.*\n.*\n/, ''));
  }
  if (leverageCode) {
    const path = fm.joinPath(dir, LEVERAGE + '.js');
    if (fm.fileExists(path)) backup(path, await read(path));
    fm.writeString(path, HEADER + leverageCode);
  }
  return targets.map((p) => fm.fileName(p));
}

async function restore() {
  if (!local.fileExists(backupDir)) throw new Error('No backup yet.');
  const names = local.listContents(backupDir);
  for (const name of names) fm.writeString(fm.joinPath(dir, name), local.readString(local.joinPath(backupDir, name)));
  return names;
}

async function say(title, message) {
  const a = new Alert(); a.title = title; a.message = message; a.addAction('OK'); await a.presentAlert();
}

async function main() {
  let mode = args.queryParameters && args.queryParameters.mode;
  if (!mode) {
    const a = new Alert();
    a.title = 'Pocket Desk Updater';
    a.message = 'Installs the latest Pocket Desk and leverage module over your current copies. Settings and Keychain credentials stay as they are.';
    a.addAction('Update to latest');
    a.addAction('Install the version before leverage (' + PREVIOUS_COMMIT + ')');
    a.addAction('Restore previous');
    a.addCancelAction('Cancel');
    mode = ['latest', 'previous', 'restore'][await a.presentSheet()];
    if (!mode) return;
  }
  let writing = false;
  try {
    if (mode === 'restore') {
      writing = true;
      const names = await restore();
      return say('Restored', names.join(', ') + '\n\nWidgets pick it up on their next refresh.');
    }
    const [mainCode, leverageCode] = mode === 'previous'
      ? [await fetchCode(RAW + PREVIOUS_COMMIT + '/public/scriptable/pocket-desk.js'), null]
      : await Promise.all([fetchCode(SITE + 'pocket-desk.js'), fetchCode(SITE + LEVERAGE + '.js')]);
    if (!mainCode.includes(MAIN_MARKER)) throw new Error('Downloaded file is not Pocket Desk.');
    writing = true;
    const names = await install(mainCode, leverageCode);
    const build = (mainCode.match(/const PD_BUILD = '([^']+)'/) || [])[1];
    await say('Installed' + (build ? ' build ' + build : ''), 'Updated ' + names.join(', ') + (leverageCode ? ' and ' + LEVERAGE + '.js' : '') +
      '.\n\nTo see it now: long-press the widget, Edit Widget, and add or remove an x in Parameter (the large widget ignores it), then tap outside. A changed configuration usually makes iOS redraw the widget; the UPDATED time in its top-right corner shows when it last ran, followed by the build.');
  } catch (err) {
    await say('Update failed', String((err && err.message) || err) +
      (writing ? '\n\nSome files may have been written; run Restore previous to undo.' : '\n\nNothing was replaced.'));
  }
}

await main();
Script.complete();
