import {
  S, onChange, effective, folderEffective, decideFolder, decideFiles, undo, ancestors, basename, isUnder,
  fmtBytes, fmtNum, esc, plural, CATEGORY_ICON,
} from '../state.js';
import { toast } from '../ui.js';
import { trashFolder, trashFiles, undoLast } from '../trash.js';

let cwd = null; // null = list of scan roots
let checklist = null;
let checklistOpen = true;

export function render(root, { go }) {
  if (cwd && !S.scan.folders[cwd]) cwd = null;

  function badge(e) {
    if (!e.d) return '';
    return `<span class="badge ${e.d} ${e.src === 'inherited' || e.src === 'folder' ? 'inh' : ''}" title="${e.folder ? 'From ' + esc(e.folder) : ''}">${e.d}${e.src === 'inherited' || e.src === 'folder' ? ' (folder)' : ''}</span>`;
  }

  function folderRow(p, max) {
    const n = S.scan.folders[p];
    const e = folderEffective(p);
    const own = S.folderDecisions[p];
    const pct = max ? (n.size / max) * 100 : 0;
    return `<div class="frow">
      <div class="fn" data-open="${esc(p)}">
        <div class="t">📁 <b>${esc(cwd ? basename(p) : p)}</b> ${badge(e)}</div>
        <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
      </div>
      <div><b>${fmtBytes(n.size)}</b><div class="muted small">${plural(n.count, 'file')}</div></div>
      <div class="row" style="gap:4px;justify-content:flex-end">
        <button class="btn sm keep" data-fk="${esc(p)}" title="Keep the whole folder">Keep</button>
        <button class="btn sm delete" data-fd="${esc(p)}" title="Move the whole folder to the Recycle Bin">🗑</button>
        ${own ? `<button class="btn sm ghost" data-fc="${esc(p)}" title="Clear folder decision">✕</button>` : ''}
        <button class="btn sm ghost" data-swipe="${esc(p)}" title="Swipe files in this folder">👆</button>
        <button class="btn sm ghost" data-reveal="${esc(p)}" title="Show in Explorer">📂</button>
      </div>
    </div>`;
  }

  function fileRow(f, max) {
    const e = effective(f.path);
    const pct = max ? (f.size / max) * 100 : 0;
    return `<div class="frow file">
      <div class="fn"><div class="t">${CATEGORY_ICON[f.category]} ${esc(f.name)} ${badge(e)}</div><div class="bar"><i style="width:${pct.toFixed(1)}%;background:#4a5263"></i></div></div>
      <div><b>${fmtBytes(f.size)}</b></div>
      <div class="row" style="gap:4px;justify-content:flex-end">
        <button class="btn sm keep" data-k="${esc(f.path)}">Keep</button>
        <button class="btn sm delete" data-d="${esc(f.path)}" title="Move to Recycle Bin">🗑</button>
        <button class="btn sm ghost" data-reveal="${esc(f.path)}">📂</button>
      </div></div>`;
  }

  function checklistHtml() {
    if (!checklist) return '<span class="muted small">Loading…</span>';
    const lookup = (p) => S.folderLower.get(p.toLowerCase());
    return checklist
      .filter((c) => c.exists)
      .map((c) => {
        const key = lookup(c.path);
        const size = key ? S.scan.folders[key].size : null;
        const e = key ? folderEffective(key) : { d: null };
        const inScan = S.scan.roots.some((r) => isUnder(c.path.toLowerCase(), r.toLowerCase()));
        return `<div class="check ${c.exists ? '' : 'missing'}">
          <div class="top"><b class="grow">${esc(c.label)}</b>${c.exists ? (size != null ? `<span class="small">${fmtBytes(size)}</span>` : `<span class="muted small">${inScan ? '< 1 MB' : 'not scanned'}</span>`) : '<span class="muted small">not found</span>'} ${badge(e)}</div>
          <div class="muted small">${esc(c.hint)}</div>
          ${c.exists ? `<div class="row" style="gap:4px"><button class="btn sm keep" data-ck="${esc(key || c.path)}">Keep</button><button class="btn sm ghost" data-reveal="${esc(c.path)}">📂 Open</button></div>` : ''}
        </div>`;
      })
      .join('');
  }

  function draw() {
    const children = cwd ? S.scan.folders[cwd].children : S.scan.roots.filter((r) => S.scan.folders[r]);
    const folders = [...children].sort((a, b) => S.scan.folders[b].size - S.scan.folders[a].size);
    const files = cwd ? [...(S.filesByDir.get(cwd) || [])].sort((a, b) => b.size - a.size) : [];
    const max = Math.max(folders[0] ? S.scan.folders[folders[0]].size : 0, files[0]?.size || 0);
    const shownSize = folders.reduce((s, p) => s + S.scan.folders[p].size, 0) + files.reduce((s, f) => s + f.size, 0);
    const restSize = cwd ? S.scan.folders[cwd].size - shownSize : 0;
    const crumbs = cwd ? [...ancestors(cwd).reverse().filter((p) => S.scan.folders[p]), cwd] : [];

    root.innerHTML = `
      <div class="folders">
        <div>
          <h1>Folders</h1>
          <p class="sub">See where the space goes. Mark a whole folder Keep or Delete; files inside inherit it unless you decide them individually.</p>
          <div class="crumbs"><a data-open="">All scanned</a>${crumbs.map((p) => ` › <a data-open="${esc(p)}">${esc(basename(p))}</a>`).join('')}</div>
          <div class="panel" style="padding:8px">
            ${folders.map((p) => folderRow(p, max)).join('')}
            ${files.slice(0, 200).map((f) => fileRow(f, max)).join('')}
            ${restSize > 0 ? `<div class="frow"><div class="muted small">+ ${fmtBytes(restSize)} in small files and folders</div></div>` : ''}
            ${!folders.length && !files.length ? '<div class="empty">Empty</div>' : ''}
          </div>
        </div>
        <div>
          <details class="panel" ${checklistOpen ? 'open' : ''} id="dontforget">
            <summary><b>Don't forget</b> <span class="muted small">· easy-to-miss things to back up</span></summary>
            <div style="margin-top:10px">${checklistHtml()}</div>
          </details>
        </div>
      </div>`;
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-open], button');
    if (!t) return;
    const d = t.dataset;
    if (d.open !== undefined) {
      cwd = d.open || null;
      draw();
      root.scrollTop = 0;
    } else if (d.fk) {
      decideFolder(d.fk, S.folderDecisions[d.fk] === 'keep' ? null : 'keep', `♥ Keep folder · ${basename(d.fk)}`);
    } else if (d.fd) {
      trashFolder(d.fd);
    } else if (d.fc) decideFolder(d.fc, null, `Cleared folder · ${basename(d.fc)}`);
    else if (d.ck) {
      decideFolder(d.ck, 'keep', `♥ Keep folder · ${basename(d.ck)}`);
      toast(`Keeping “${basename(d.ck)}”`);
    } else if (d.k) decideFiles([d.k], 'keep', `♥ Keep · ${basename(d.k)}`);
    else if (d.d) {
      trashFiles([d.d], `🗑 ${basename(d.d)}`);
      toast(`Moving “${basename(d.d)}” to the Recycle Bin`, { label: 'Undo', fn: () => undoLast() });
    }
    else if (d.reveal) window.api.reveal(d.reveal);
    else if (d.swipe) {
      Object.assign(S.filter, { folder: d.swipe, category: 'all', tag: 'all', q: '', suggestion: 'all' });
      go('swipe');
    }
  });

  root.addEventListener('toggle', (e) => {
    if (e.target.id === 'dontforget') checklistOpen = e.target.open;
  }, true);

  const unsub = onChange(() => root.isConnected && draw());
  draw();
  if (!checklist)
    window.api.checklist().then((c) => {
      checklist = c;
      if (root.isConnected) draw();
    });
  return unsub;
}
