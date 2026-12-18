import { S, setScan, emit, persist, fmtBytes, fmtNum, esc, ago, fmtDate } from '../state.js';
import { toast } from '../ui.js';

const SIZES = [
  [0, 'Everything'],
  [100 * 1024, '100 KB'],
  [1024 * 1024, '1 MB'],
  [10 * 1024 * 1024, '10 MB'],
  [100 * 1024 * 1024, '100 MB'],
];

export function render(root, { go }) {
  let drives = [];
  let scanning = false;
  let off = null;

  function draw() {
    const last = S.scan;
    root.innerHTML = `
      <h1>Scan</h1>
      <p class="sub">Pick drives or folders. Files are listed from heaviest to smallest so you can swipe through them. Swiping left moves a file to the Recycle Bin (you get 5 seconds to undo).</p>

      ${last ? `<div class="panel row">
        <div class="grow"><b>Last scan</b> <span class="muted">· ${ago(last.scannedAt)} (${fmtDate(last.scannedAt)})${last.cancelled ? ' · stopped early' : ''}</span><br>
          <span class="muted small">${fmtNum(last.files.length)} files listed · ${fmtBytes(last.stats.bytesSeen)} scanned in ${esc(last.roots.join(', '))}</span></div>
        <button class="btn primary" id="continue">Continue swiping →</button></div>` : ''}

      <div class="panel">
        <h2>What to scan</h2>
        <div class="drives" id="drives">${drives.map((d) => `<button class="chip ${S.roots.includes(d) ? 'on' : ''}" data-drive="${esc(d)}">💽 ${esc(d)}</button>`).join('')}
          <button class="chip" id="addFolder">＋ Add folder…</button></div>
        <div class="rootlist">${S.roots.map((r, i) => `<div class="r"><span class="grow mono">${esc(r)}</span><button class="btn ghost sm" data-rm="${i}">Remove</button></div>`).join('') || '<span class="muted small">Nothing selected yet.</span>'}</div>
      </div>

      <div class="panel">
        <h2>Options</h2>
        <div class="row wrap">
          <label class="row">List files bigger than
            <select id="minSize">${SIZES.map(([v, l]) => `<option value="${v}" ${v === S.minSize ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="row"><input type="checkbox" id="sys" ${S.includeSystem ? 'checked' : ''}/> Include Windows / Program Files</label>
        </div>
        <p class="muted small" style="margin:10px 0 0">Smaller files still count toward folder sizes (Folders view). Keys and password databases are always listed. Recycle Bin and System Volume Information are always skipped.</p>
      </div>

      <div class="row wrap">
        ${last
          ? `<button class="btn primary" id="start" data-fresh="1" ${S.roots.length && !scanning ? '' : 'disabled'} title="Clears your Keep / Later marks so every file shows up again">↻ Rescan & review everything again</button>
             <button class="btn" id="start" data-fresh="0" ${S.roots.length && !scanning ? '' : 'disabled'} title="Files you already decided stay out of Swipe">↻ Rescan, keep my decisions</button>`
          : `<button class="btn primary" id="start" ${S.roots.length && !scanning ? '' : 'disabled'}>Start scan</button>`}
      </div>
      ${last ? '<p class="muted small">Files already moved to the Recycle Bin are not affected either way.</p>' : ''}
      <div id="progress"></div>`;
  }

  function drawProgress(p) {
    const el = root.querySelector('#progress');
    if (!el) return;
    if (p.phase === 'scan') {
      el.innerHTML = `<div class="panel" style="margin-top:16px">
        <div class="row"><b class="grow">Scanning…</b><button class="btn sm" id="cancel">Stop</button></div>
        <div class="progress-grid">
          <div class="stat"><b>${fmtNum(p.filesSeen)}</b><span class="muted small">files seen</span></div>
          <div class="stat"><b>${fmtBytes(p.bytesSeen)}</b><span class="muted small">total size</span></div>
          <div class="stat"><b>${fmtNum(p.listed)}</b><span class="muted small">listed for review</span></div>
          <div class="stat"><b>${fmtNum(p.dirsSeen)}</b><span class="muted small">folders</span></div>
        </div>
        <div class="current mono muted">${esc(p.current || '')}</div></div>`;
    } else if (p.phase === 'dupes') {
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      el.innerHTML = `<div class="panel" style="margin-top:16px">
        <div class="row"><b class="grow">Looking for duplicates… ${p.total ? `${fmtNum(p.done)} / ${fmtNum(p.total)}` : ''}</b><button class="btn sm" id="cancel">Skip</button></div>
        <div class="bar" style="margin-top:12px"><i style="width:${pct}%"></i></div></div>`;
    } else if (p.phase === 'saving') {
      el.innerHTML = `<div class="panel" style="margin-top:16px"><b>Saving results…</b></div>`;
    }
  }

  async function start(fresh) {
    if (fresh) {
      S.decisions = {};
      S.folderDecisions = {};
      S.undo = [];
    }
    Object.assign(S.filter, { category: 'all', tag: 'all', folder: null, q: '', suggestion: 'all', minSize: 0, decision: 'undecided' });
    scanning = true;
    persist();
    draw();
    drawProgress({ phase: 'scan', filesSeen: 0, bytesSeen: 0, listed: 0, dirsSeen: 0 });
    off = window.api.onScanProgress(drawProgress);
    try {
      const scan = await window.api.startScan({ roots: S.roots, minSize: S.minSize, includeSystem: S.includeSystem });
      setScan(scan);
      emit('scan');
      toast(`Found ${fmtNum(scan.files.length)} files to review.`);
      go('swipe');
    } catch (e) {
      toast('Scan failed: ' + e.message);
      scanning = false;
      draw();
    } finally {
      off?.();
      off = null;
    }
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'continue') go('swipe');
    else if (t.id === 'start') start(t.dataset.fresh === '1');
    else if (t.id === 'cancel') window.api.cancelScan();
    else if (t.id === 'addFolder') {
      const picked = await window.api.pickFolders();
      for (const p of picked) if (!S.roots.includes(p)) S.roots.push(p);
      persist();
      draw();
    } else if (t.dataset.drive) {
      const d = t.dataset.drive;
      S.roots = S.roots.includes(d) ? S.roots.filter((r) => r !== d) : [...S.roots, d];
      persist();
      draw();
    } else if (t.dataset.rm) {
      S.roots.splice(+t.dataset.rm, 1);
      persist();
      draw();
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'minSize') S.minSize = +e.target.value;
    if (e.target.id === 'sys') S.includeSystem = e.target.checked;
    persist();
  });

  draw();
  window.api.listDrives().then((d) => {
    drives = d;
    if (!scanning) draw();
  });
  return () => off?.();
}
