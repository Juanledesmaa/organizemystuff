import { S, setScan, onChange, emit, persist, totals, removePaths, fmtBytes, plural, basename } from './state.js';
import { toast } from './ui.js';
import * as scanView from './views/scan.js';
import * as swipeView from './views/swipe.js';
import * as browseView from './views/browse.js';
import * as foldersView from './views/folders.js';
import * as reviewView from './views/review.js';

const VIEWS = { scan: scanView, swipe: swipeView, browse: browseView, folders: foldersView, review: reviewView };
let currentName = null;
let cleanup = null;

export function go(name) {
  if (!S.scan && name !== 'scan') name = 'scan';
  if (cleanup) cleanup();
  cleanup = null;
  currentName = name;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  const root = document.getElementById('view');
  root.innerHTML = '';
  root.scrollTop = 0;
  cleanup = VIEWS[name].render(root, { go }) || null;
}
window.__go = go;

function renderTotals() {
  const el = document.getElementById('totals');
  if (!S.scan) {
    el.innerHTML = '';
    return;
  }
  const t = totals();
  el.innerHTML = `
    <div class="t keep">Keeping<b>${fmtBytes(t.keep)}</b>${plural(t.keepN, 'item')}</div>
    <div class="t delete">In Recycle Bin<b>${fmtBytes(S.trashed.bytes)}</b>${plural(S.trashed.count, 'file')}</div>
    <div class="t undecided">To review<b>${fmtBytes(t.undecided)}</b>${plural(t.undecidedN, 'file')}</div>`;
}

let totalsTimer;
onChange(() => {
  clearTimeout(totalsTimer);
  totalsTimer = setTimeout(renderTotals, 60);
});

document.querySelector('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) go(b.dataset.view);
});

window.api.onTrashDone(({ trashed, failed }) => {
  removePaths(trashed);
  if (failed.length) {
    for (const f of failed) {
      if (S.decisions[f.path] === 'delete') delete S.decisions[f.path];
      if (S.folderDecisions[f.path] === 'delete') delete S.folderDecisions[f.path];
    }
    persist();
    emit('decision');
    toast(failed.length === 1 ? `Couldn't move “${basename(failed[0].path)}” to the Recycle Bin: ${failed[0].error}` : `${failed.length} items couldn't be moved to the Recycle Bin. They're back in your list.`);
  }
});

(async function init() {
  const { state, scan, platform } = await window.api.load();
  S.platform = platform;
  Object.assign(S, {
    roots: state.roots,
    minSize: state.minSize,
    includeSystem: state.includeSystem,
    decisions: state.decisions || {},
    folderDecisions: state.folderDecisions || {},
    trashed: state.trashed || { bytes: 0, count: 0, log: [] },
  });
  // A "delete" that never reached the Recycle Bin (app crashed mid-undo-window) goes back to undecided.
  for (const [k, v] of Object.entries(S.decisions)) if (v === 'delete') delete S.decisions[k];
  for (const [k, v] of Object.entries(S.folderDecisions)) if (v === 'delete') delete S.folderDecisions[k];
  persist();
  setScan(scan);
  renderTotals();
  go(scan ? 'swipe' : 'scan');
})();
