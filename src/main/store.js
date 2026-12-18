const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const dir = () => app.getPath('userData');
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

const DEFAULT_STATE = { roots: [], minSize: 1024 * 1024, includeSystem: false, decisions: {}, folderDecisions: {} };

module.exports = {
  loadState: () => ({ ...DEFAULT_STATE, ...readJson(statePath(), {}) }),
  saveState: (s) => writeJson(statePath(), s),
  loadScan: () => readJson(scanPath(), null),
  saveScan: (s) => writeJson(scanPath(), s),
};
