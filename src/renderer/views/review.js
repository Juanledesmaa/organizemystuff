import { S, emit, persist, onChange, totals, backupPlan, effective, isUnder, fmtBytes, fmtNum, esc, plural } from '../state.js';
import { confirmModal, toast } from '../ui.js';

let dest = null;
let lastBackup = null;

export function render(root, { go }) {
  let running = false;
  let progress = null;
  let free = null;

  function seeIn(decision) {
    Object.assign(S.filter, { decision, category: 'all', tag: 'all', q: '', folder: null, suggestion: 'all', minSize: 0 });
    go('browse');
  }

  function draw() {
    const t = totals();
    const bp = backupPlan();
    const need = bp.totalBytes;
    const pct = progress && progress.total ? Math.min(100, (progress.bytes / progress.total) * 100) : 0;
    const onScanned = dest && S.scan.roots.some((r) => isUnder(dest, r));
    const r = lastBackup;

    root.innerHTML = `
      <h1>Back up</h1>
      <p class="sub">Copy everything you chose to keep to another drive before you format.</p>

      <div class="cards4" style="grid-template-columns:repeat(3,1fr)">
        <div class="big-stat keep">Keeping<b>${fmtBytes(t.keep)}</b><a href="#" data-see="keep" class="small muted">${plural(t.keepN, 'item')} · see list</a></div>
        <div class="big-stat delete">In Recycle Bin<b>${fmtBytes(S.trashed.bytes)}</b><a href="#" id="openBin" class="small muted">${plural(S.trashed.count, 'file')} · open Recycle Bin</a></div>
        <div class="big-stat undecided">To review<b>${fmtBytes(t.undecided + t.skip)}</b><a href="#" data-see="undecided" class="small muted">${plural(t.undecidedN + t.skipN, 'file')} · see list</a></div>
      </div>
      ${t.undecidedN + t.skipN ? `<div class="warnbox">⚠️ ${plural(t.undecidedN + t.skipN, 'file')} (${fmtBytes(t.undecided + t.skip)}) still have no decision. If they're on the drive you format, they'll be lost unless you keep them.</div>` : ''}

      <div class="panel">
        <div class="row wrap">
          <button class="btn" id="pickDest" ${running ? 'disabled' : ''}>📁 ${dest ? 'Change backup drive' : 'Choose backup drive / folder'}</button>
          ${dest ? `<span class="mono">${esc(dest)}</span>` : ''}
        </div>
        <p class="small">To copy: <b>${fmtBytes(need)}</b>
          ${dest && free != null ? ` · free there: <b style="color:${free < need ? 'var(--del)' : 'var(--keep)'}">${fmtBytes(free)}</b>${free < need ? ' (not enough space)' : ''}` : ''}</p>
        ${onScanned ? '<div class="warnbox">This folder is inside what you scanned. If you are formatting that drive, choose an external drive instead.</div>' : ''}
        <div class="row">
          <button class="btn primary" id="run" ${!dest || running || !(bp.files.length + bp.folders.length) ? 'disabled' : ''}>Start backup</button>
          ${running ? '<button class="btn" id="stop">Stop</button>' : ''}
        </div>
        ${running && progress ? `<div class="bar" style="margin-top:12px"><i style="width:${pct.toFixed(1)}%"></i></div>
          <div class="small muted" style="margin-top:6px">${fmtBytes(progress.bytes || 0)} of ${fmtBytes(progress.total)}</div>
          <div class="current mono muted">${esc(progress.current || '')}</div>` : ''}
        ${r ? `<p><b>✔ Copied ${plural(r.copied, 'file')}${r.skipped ? `, ${fmtNum(r.skipped)} already there` : ''} (${fmtBytes(r.bytes)})${r.cancelled ? ' · stopped early' : ''}</b></p>
          ${r.failed.length ? `<div class="warnbox">${plural(r.failed.length, 'file')} failed:<div class="errlist mono select-text">${r.failed.slice(0, 200).map((f) => `${esc(f.path)} — ${esc(f.error)}`).join('<br>')}</div></div>` : ''}` : ''}
        <p class="muted small">Folders are recreated inside the backup (e.g. <span class="mono">Backup\\C\\Users\\you\\Pictures</span>). Running it again only copies what's missing.</p>
      </div>

      <div class="row">
        <button class="btn" id="export">⬇ Export list (CSV)</button>
        <span class="grow"></span>
        <button class="btn ghost" id="reset">Clear all decisions</button>
      </div>`;
  }

  async function refreshFree() {
    free = dest ? await window.api.diskFree(dest) : null;
    draw();
  }

  async function runBackup() {
    const plan = backupPlan();
    if (free != null && free < plan.totalBytes) {
      const ok = await confirmModal({ title: 'Not enough space', bodyHtml: `<p>You need about ${fmtBytes(plan.totalBytes)} but only ${fmtBytes(free)} is free. Copy as much as fits?</p>`, okText: 'Continue' });
      if (!ok) return;
    }
    running = true;
    progress = { bytes: 0, total: plan.totalBytes };
    draw();
    const off = window.api.onExecProgress((p) => {
      progress = p;
      draw();
    });
    try {
      lastBackup = await window.api.backup(plan, dest);
      toast('Backup finished.');
    } catch (e) {
      toast('Backup failed: ' + e.message);
    } finally {
      off();
      running = false;
      progress = null;
      refreshFree();
    }
  }

  async function exportCsv() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['decision', 'type', 'size_bytes', 'size', 'path', 'insights'].join(',')];
    for (const [p, v] of Object.entries(S.folderDecisions)) rows.push([v, 'folder', S.scan.folders[p]?.size ?? '', q(fmtBytes(S.scan.folders[p]?.size)), q(p), ''].join(','));
    for (const f of S.scan.files) {
      const e = effective(f.path);
      rows.push([e.d || 'undecided', f.category, f.size, q(fmtBytes(f.size)), q(f.path), q(f.tags.join(' '))].join(','));
    }
    for (const t of S.trashed.log) rows.push(['recycle bin', '', t.size, q(fmtBytes(t.size)), q(t.path), ''].join(','));
    const saved = await window.api.exportCsv(rows.join('\r\n'), `organize-my-stuff-${new Date().toISOString().slice(0, 10)}.csv`);
    if (saved) toast('Saved ' + saved);
  }

  root.addEventListener('click', async (e) => {
    const a = e.target.closest('a');
    if (a) {
      e.preventDefault();
      if (a.dataset.see) seeIn(a.dataset.see);
      if (a.id === 'openBin') window.api.openRecycleBin();
      return;
    }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'pickDest') {
      const d = await window.api.pickDest();
      if (d) {
        dest = d;
        refreshFree();
      }
    } else if (b.id === 'run') runBackup();
    else if (b.id === 'stop') window.api.cancelExec();
    else if (b.id === 'export') exportCsv();
    else if (b.id === 'reset') {
      const ok = await confirmModal({ title: 'Clear all decisions?', bodyHtml: '<p>Every Keep / Later mark is cleared and all files come back to Swipe. Nothing on disk is touched.</p>', okText: 'Clear', danger: true });
      if (ok) {
        S.decisions = {};
        S.folderDecisions = {};
        S.undo = [];
        persist();
        emit('reset');
      }
    }
  });

  const unsub = onChange(() => root.isConnected && !running && draw());
  draw();
  if (dest) refreshFree();
  return unsub;
}
