import {
  S, setScan, emit, persist, onChange, totals, backupPlan, trashPlan, effective, isUnder,
  fmtBytes, fmtNum, esc, plural,
} from '../state.js';
import { confirmModal, toast } from '../ui.js';

let dest = null;
let lastBackup = null;
let lastTrash = null;

export function render(root, { go }) {
  let running = null; // 'backup' | 'trash'
  let progress = null;
  let free = null;

  function seeIn(decision) {
    Object.assign(S.filter, { decision, category: 'all', tag: 'all', q: '', folder: null, suggestion: 'all', minSize: 0 });
    go('browse');
  }

  function resultHtml(r, kind) {
    if (!r) return '';
    const head = kind === 'backup'
      ? `✔ Copied ${plural(r.copied, 'file')}${r.skipped ? `, ${fmtNum(r.skipped)} already there` : ''} (${fmtBytes(r.bytes)})${r.cancelled ? ' · stopped early' : ''}`
      : `✔ Moved ${plural(r.trashed.length, 'item')} to the Recycle Bin${r.cancelled ? ' · stopped early' : ''}`;
    return `<div style="margin-top:12px"><b>${head}</b>
      ${r.failed.length ? `<div class="warnbox">${fmtNum(r.failed.length)} failed:<div class="errlist mono select-text">${r.failed.slice(0, 200).map((f) => `${esc(f.path)} — ${esc(f.error)}`).join('<br>')}</div></div>` : ''}</div>`;
  }

  function draw() {
    const t = totals();
    const bp = backupPlan();
    const tp = trashPlan();
    const need = bp.totalBytes;
    const pct = progress && progress.total ? Math.min(100, ((progress.bytes ?? progress.done) / progress.total) * 100) : 0;

    root.innerHTML = `
      <h1>Review</h1>
      <p class="sub">Back up what you're keeping, clear what you don't need, and export the list for peace of mind.</p>
      <div class="cards4">
        <div class="big-stat keep">Keep<b>${fmtBytes(t.keep)}</b><a href="#" data-see="keep" class="small" style="color:var(--muted)">${plural(t.keepN, 'item')} · view</a></div>
        <div class="big-stat delete">Delete<b>${fmtBytes(t.delete)}</b><a href="#" data-see="delete" class="small" style="color:var(--muted)">${plural(t.deleteN, 'item')} · view</a></div>
        <div class="big-stat">Skipped<b>${fmtBytes(t.skip)}</b><a href="#" data-see="skip" class="small" style="color:var(--muted)">${plural(t.skipN, 'file')} · view</a></div>
        <div class="big-stat undecided">Undecided<b>${fmtBytes(t.undecided)}</b><a href="#" data-see="undecided" class="small" style="color:var(--muted)">${plural(t.undecidedN, 'file')} · view</a></div>
      </div>
      ${t.undecidedN + t.skipN ? `<div class="warnbox">⚠️ ${fmtNum(t.undecidedN + t.skipN)} listed files (${fmtBytes(t.undecided + t.skip)}) have no decision. If they're on the drive you format, they'll be gone unless you back them up.</div>` : ''}

      <div class="panel">
        <h2>1 · Back up what you keep</h2>
        <p class="muted small" style="margin-top:-4px">Copies every kept file and folder to another drive, keeping the original folder structure (e.g. <span class="mono">Backup\\C\\Users\\you\\Pictures\\…</span>). Files already copied with the same size are skipped, so you can run it again safely.</p>
        <div class="row wrap">
          <button class="btn" id="pickDest" ${running ? 'disabled' : ''}>📁 ${dest ? 'Change destination' : 'Choose destination'}</button>
          ${dest ? `<span class="mono">${esc(dest)}</span>` : '<span class="muted">No destination yet</span>'}
        </div>
        <p class="small">To copy: <b>${fmtBytes(need)}</b> (${plural(bp.folders.length, 'folder')}, ${plural(bp.files.length, 'file')})
          ${dest && free != null ? ` · free on destination: <b style="color:${free < need ? 'var(--del)' : 'var(--keep)'}">${fmtBytes(free)}</b>${free < need ? ' — not enough space!' : ''}` : ''}</p>
        ${dest && S.scan.roots.some((r) => isUnder(dest, r)) ? '<div class="warnbox">This destination is on a drive/folder you scanned. If you are formatting that drive, pick an external drive instead.</div>' : ''}
        <div class="row">
          <button class="btn primary" id="runBackup" ${!dest || running || !(bp.files.length + bp.folders.length) ? 'disabled' : ''}>Start backup</button>
          ${running === 'backup' ? '<button class="btn" id="stop">Stop</button>' : ''}
        </div>
        ${running === 'backup' && progress ? `<div class="bar" style="margin-top:12px"><i style="width:${pct.toFixed(1)}%"></i></div>
          <div class="small muted" style="margin-top:6px">${fmtBytes(progress.bytes || 0)} of ${fmtBytes(progress.total)} · ${fmtNum(progress.copied || 0)} copied</div>
          <div class="current mono muted">${esc(progress.current || '')}</div>` : ''}
        ${resultHtml(lastBackup, 'backup')}
      </div>

      <div class="panel">
        <h2>2 · Move deleted items to the Recycle Bin</h2>
        <p class="muted small" style="margin-top:-4px">Optional. Useful for drives you're <i>not</i> formatting, or to slim things down before backing up. Items go to the Recycle Bin, not permanently deleted.</p>
        <p class="small">${plural(tp.items.length, 'item')} · <b>${fmtBytes(tp.bytes)}</b></p>
        ${tp.conflicts.length ? `<div class="warnbox">${fmtNum(tp.conflicts.length)} folder(s) marked Delete contain things you marked Keep, so they won't be touched (only individually deleted files inside them will):<div class="errlist mono">${tp.conflicts.map(esc).join('<br>')}</div></div>` : ''}
        <div class="row">
          <button class="btn delete" id="runTrash" ${running || !tp.items.length ? 'disabled' : ''}>Move to Recycle Bin…</button>
          ${running === 'trash' ? '<button class="btn" id="stop">Stop</button>' : ''}
        </div>
        ${running === 'trash' && progress ? `<div class="bar" style="margin-top:12px"><i style="width:${pct.toFixed(1)}%;background:var(--del)"></i></div>
          <div class="current mono muted" style="margin-top:6px">${esc(progress.current || '')}</div>` : ''}
        ${resultHtml(lastTrash, 'trash')}
      </div>

      <div class="panel">
        <h2>3 · Export</h2>
        <p class="muted small" style="margin-top:-4px">Save a CSV of every decision (opens in Excel). Handy as a checklist or to compare after reinstalling.</p>
        <div class="row"><button class="btn" id="export">⬇ Export decisions (CSV)</button>
          <span class="grow"></span><button class="btn ghost" id="reset">Reset all decisions</button></div>
      </div>`;
  }

  async function refreshFree() {
    free = dest ? await window.api.diskFree(dest) : null;
    draw();
  }

  async function runBackup() {
    const plan = backupPlan();
    if (free != null && free < plan.totalBytes) {
      const ok = await confirmModal({ title: 'Not enough space', bodyHtml: `<p>You need about ${fmtBytes(plan.totalBytes)} but only ${fmtBytes(free)} is free. Continue anyway? It will stop copying files once the disk is full.</p>`, okText: 'Continue' });
      if (!ok) return;
    }
    running = 'backup';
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
      running = null;
      progress = null;
      refreshFree();
    }
  }

  async function runTrash() {
    const plan = trashPlan();
    // flag anything important that would go along with deleted folders
    const risky = S.scan.files.filter((f) => {
      const e = effective(f.path);
      return e.d === 'delete' && (f.tags.includes('critical') || (e.src === 'folder' && f.suggestion === 'keep'));
    });
    const ok = await confirmModal({
      title: `Move ${plural(plan.items.length, 'item')} to the Recycle Bin?`,
      bodyHtml: `<p>${fmtBytes(plan.bytes)} will be moved to the Recycle Bin. You can restore them from there until you empty it.</p>
        ${risky.length ? `<div class="warnbox">⚠️ ${fmtNum(risky.length)} of these look important (keys or personal files inside deleted folders):<div class="errlist mono">${risky.slice(0, 50).map((f) => esc(f.path)).join('<br>')}</div></div>` : ''}
        <p class="muted small">Files on drives without a Recycle Bin (some USB/network drives) may fail instead of being deleted.</p>`,
      okText: 'Move to Recycle Bin',
      danger: true,
    });
    if (!ok) return;
    running = 'trash';
    progress = { done: 0, total: plan.items.length };
    draw();
    const off = window.api.onExecProgress((p) => {
      progress = p;
      draw();
    });
    try {
      const res = await window.api.trash(plan);
      lastTrash = res;
      for (const p of res.trashed) {
        delete S.decisions[p];
        delete S.folderDecisions[p];
      }
      setScan(res.scan);
      persist();
      emit('trash');
      toast(`Moved ${plural(res.trashed.length, 'item')} to the Recycle Bin.`);
    } catch (e) {
      toast('Failed: ' + e.message);
    } finally {
      off();
      running = null;
      progress = null;
      draw();
    }
  }

  async function exportCsv() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['decision', 'source', 'type', 'size_bytes', 'size', 'path', 'insights', 'suggestion'].join(',')];
    for (const [p, v] of Object.entries(S.folderDecisions)) {
      rows.push([v, 'folder', 'folder', S.scan.folders[p]?.size ?? '', q(fmtBytes(S.scan.folders[p]?.size)), q(p), '', ''].join(','));
    }
    for (const f of S.scan.files) {
      const e = effective(f.path);
      rows.push([e.d || 'undecided', e.src === 'folder' ? 'inherited' : e.src || '', f.category, f.size, q(fmtBytes(f.size)), q(f.path), q(f.tags.join(' ')), f.suggestion].join(','));
    }
    const saved = await window.api.exportCsv(rows.join('\r\n'), `organize-my-stuff-${new Date().toISOString().slice(0, 10)}.csv`);
    if (saved) toast('Saved ' + saved);
  }

  root.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-see]');
    if (a) {
      e.preventDefault();
      return seeIn(a.dataset.see);
    }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'pickDest') {
      const d = await window.api.pickDest();
      if (d) {
        dest = d;
        refreshFree();
      }
    } else if (b.id === 'runBackup') runBackup();
    else if (b.id === 'runTrash') runTrash();
    else if (b.id === 'stop') window.api.cancelExec();
    else if (b.id === 'export') exportCsv();
    else if (b.id === 'reset') {
      const ok = await confirmModal({ title: 'Reset all decisions?', bodyHtml: '<p>Every Keep / Delete / Skip mark will be cleared. Files on disk are not touched.</p>', okText: 'Reset', danger: true });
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
