const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Portable build: keep decisions next to the .exe (e.g. on a USB stick) when that folder is writable.
function pickDir() {
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (exeDir) {
    const d = path.join(exeDir, 'OrganizeMyStuff-data');
    try {
      fs.mkdirSync(d, { recursive: true });
      fs.accessSync(d, fs.constants.W_OK);
      return d;
    } catch {
      /* read-only location, fall back */
    }
  }
  return app.getPath('userData');
}
let cached;
const dir = () => (cached ??= pickDir());
const statePath = () => path.join(dir(), 'state.json');
const scanPath = () => path.join(dir(), 'scan.json');

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, p); // atomic-ish replace so a crash never leaves a half-written file
}

const DEFAULT_STATE = { roots: [], minSize: 1024 * 1024, includeSystem: false, decisions: {}, folderDecisions: {}, trashed: { bytes: 0, count: 0, log: [] } };

module.exports = {
  loadState: () => ({ ...DEFAULT_STATE, ...readJson(statePath(), {}) }),
  saveState: (s) => writeJson(statePath(), s),
  loadScan: () => readJson(scanPath(), null),
  saveScan: (s) => writeJson(scanPath(), s),
};
