import { S, setScan, onChange, totals, fmtBytes, fmtNum, plural } from './state.js';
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
    <div class="t keep">Keep<b>${fmtBytes(t.keep)}</b>${plural(t.keepN, 'item')}</div>
    <div class="t delete">Delete<b>${fmtBytes(t.delete)}</b>${plural(t.deleteN, 'item')}</div>
    <div class="t undecided">Undecided<b>${fmtBytes(t.undecided)}</b>${plural(t.undecidedN, 'file')}</div>`;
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

(async function init() {
  const { state, scan, platform } = await window.api.load();
  S.platform = platform;
  Object.assign(S, { roots: state.roots, minSize: state.minSize, includeSystem: state.includeSystem, decisions: state.decisions || {}, folderDecisions: state.folderDecisions || {} });
  setScan(scan);
  renderTotals();
  go(scan ? 'swipe' : 'scan');
})();
