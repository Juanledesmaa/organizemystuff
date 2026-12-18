import {
  S, onChange, effective, matches, sorted, decideFiles, basename,
  fmtBytes, fmtDate, fmtNum, esc, plural, CATEGORIES, CATEGORY_ICON, TAGS,
} from '../state.js';
import { confirmModal, toast } from '../ui.js';
import { trashFiles, undoLast } from '../trash.js';

const ROW = 46;
const SIZE_OPTS = [[0, 'Any size'], [10 * 2 ** 20, '≥ 10 MB'], [100 * 2 ** 20, '≥ 100 MB'], [2 ** 30, '≥ 1 GB'], [5 * 2 ** 30, '≥ 5 GB']];

export function render(root, { go }) {
  let list = [];
  let selected = new Set();
  let lastClicked = -1;

  function compute() {
    list = sorted(S.scan.files.filter((f) => matches(f, S.filter)));
    selected = new Set([...selected].filter((p) => S.byPath.has(p)));
  }

  function layout() {
    const F = S.filter;
    const opt = (v, l, cur) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`;
    root.innerHTML = `
      <div class="browse">
        <h1>Browse</h1>
        <p class="sub">Filter, sort and decide in bulk. 🗑 moves files to the Recycle Bin (you get a few seconds to undo).</p>
        <div class="toolbar">
          <input id="q" placeholder="Search name or path…" value="${esc(F.q)}" style="width:240px"/>
          <select id="category">${opt('all', 'All types', F.category)}${CATEGORIES.map((c) => opt(c, CATEGORY_ICON[c] + ' ' + c, F.category)).join('')}</select>
          <select id="tag">${opt('all', 'Any insight', F.tag)}${Object.entries(TAGS).map(([k, t]) => opt(k, t.label, F.tag)).join('')}</select>
          <select id="suggestion">${opt('all', 'Any suggestion', F.suggestion)}${opt('keep', 'Suggests keep', F.suggestion)}${opt('delete', 'Suggests delete', F.suggestion)}${opt('review', 'No suggestion', F.suggestion)}</select>
          <select id="decision">${opt('all', 'Any decision', F.decision)}${opt('undecided', 'Undecided', F.decision)}${opt('keep', 'Keep', F.decision)}${opt('skip', 'Later', F.decision)}</select>
          <select id="minSize">${SIZE_OPTS.map(([v, l]) => opt(v, l, F.minSize)).join('')}</select>
          ${F.folder ? `<button class="chip on" id="clearFolder">📁 ${esc(basename(F.folder))} ✕</button>` : ''}
        </div>
        <div class="bulkbar" id="bulk"></div>
        <div class="table">
          <div class="thead">
            <span><input type="checkbox" id="all"/></span>
            <span data-sort="name">Name ${arrow('name')}</span>
            <span data-sort="size">Size ${arrow('size')}</span>
            <span data-sort="mtime">Modified ${arrow('mtime')}</span>
            <span>Insights</span>
            <span>Decision</span>
          </div>
          <div class="tbody" id="tbody"><div id="spacer"></div></div>
        </div>
      </div>`;
    drawBulk();
    drawRows();
    root.querySelector('#tbody').addEventListener('scroll', drawRows);
  }

  const arrow = (k) => (S.sort.key === k ? (S.sort.dir < 0 ? '↓' : '↑') : '');

  function drawBulk() {
    const total = list.reduce((s, f) => s + f.size, 0);
    const selBytes = [...selected].reduce((s, p) => s + (S.byPath.get(p)?.size || 0), 0);
    const n = selected.size;
    root.querySelector('#bulk').innerHTML = n
      ? `<b>${fmtNum(n)} selected</b> <span class="muted">(${fmtBytes(selBytes)})</span>
         <button class="btn sm keep" data-bulk="keep">Keep</button><button class="btn sm delete" data-bulk="delete">🗑 Recycle Bin</button>
         <button class="btn sm ghost" data-bulk="clear">Clear</button>
         <span class="grow"></span><button class="btn sm ghost" id="unselect">Unselect</button>`
      : `<b>${plural(list.length, 'file')}</b> <span class="muted">· ${fmtBytes(total)}</span><span class="grow"></span>
         <button class="btn sm" id="swipeThese" ${list.length ? '' : 'disabled'}>👆 Swipe these</button>
         <button class="btn sm" id="acceptSug" ${list.length ? '' : 'disabled'}>Accept suggestions</button>
         <button class="btn sm keep" data-all="keep" ${list.length ? '' : 'disabled'}>Keep all</button>
         <button class="btn sm delete" data-all="delete" ${list.length ? '' : 'disabled'}>🗑 Recycle all</button>`;
  }

  function drawRows() {
    const body = root.querySelector('#tbody');
    if (!body) return;
    const spacer = body.querySelector('#spacer');
    spacer.style.height = list.length * ROW + 'px';
    const start = Math.max(0, Math.floor(body.scrollTop / ROW) - 5);
    const end = Math.min(list.length, start + Math.ceil(body.clientHeight / ROW) + 10);
    body.querySelectorAll('.trow').forEach((r) => r.remove());
    if (!list.length) {
      spacer.innerHTML = '<div class="empty">No files match these filters.</div>';
      return;
    }
    spacer.innerHTML = '';
    let html = '';
    for (let i = start; i < end; i++) {
      const f = list[i];
      const e = effective(f.path);
      const seg = (v, l) => `<button class="${v} ${e.d === v ? 'on' : ''} ${e.d === v && e.src === 'folder' ? 'inh' : ''}" data-set="${v}" title="${e.src === 'folder' && e.d === v ? 'Inherited from folder ' + esc(e.folder) : ''}">${l}</button>`;
      html += `<div class="trow ${selected.has(f.path) ? 'sel' : ''}" style="top:${i * ROW}px" data-i="${i}">
        <span><input type="checkbox" data-check ${selected.has(f.path) ? 'checked' : ''}/></span>
        <span class="nm" title="${esc(f.path)}"><div>${CATEGORY_ICON[f.category]} ${esc(f.name)}</div><div class="muted small">${esc(f.dir)}</div></span>
        <span><b>${fmtBytes(f.size)}</b></span>
        <span class="muted small">${fmtDate(f.mtime)}</span>
        <span class="tags">${f.tags.map((t) => (TAGS[t] ? `<span class="tag ${TAGS[t].cls}">${TAGS[t].label}</span>` : '')).join('')}</span>
        <span class="seg">${seg('keep', 'Keep')}${seg('skip', 'Later')}${seg('delete', '🗑')}</span>
      </div>`;
    }
    body.insertAdjacentHTML('beforeend', html);
  }

  function refresh() {
    compute();
    drawBulk();
    drawRows();
  }

  async function applyAll(value) {
    const paths = list.map((f) => f.path);
    const bytes = list.reduce((s, f) => s + f.size, 0);
    if (value === 'delete') return recycle(paths);
    const ok = await confirmModal({
      title: `Keep all ${plural(paths.length, 'file')}?`,
      bodyHtml: `<p>Marks every file in this list (${fmtBytes(bytes)}) as Keep.</p>`,
      okText: 'Keep all',
    });
    if (ok) decideFiles(paths, value, `♥ Keep ${plural(paths.length, 'file')}`);
  }

  async function recycle(paths) {
    if (!paths.length) return false;
    const files = paths.map((p) => S.byPath.get(p));
    const important = files.filter((f) => f.tags.includes('critical') || f.suggestion === 'keep');
    const ok = await confirmModal({
      title: `Move ${plural(paths.length, 'file')} to the Recycle Bin?`,
      bodyHtml: `<p>${fmtBytes(files.reduce((s, f) => s + f.size, 0))} will be moved to the Recycle Bin.</p>
        ${important.length ? `<div class="warnbox">⚠️ ${plural(important.length, 'file')} look personal or important:<div class="errlist mono">${important.slice(0, 30).map((f) => esc(f.name)).join('<br>')}</div></div>` : ''}`,
      okText: 'Move to Recycle Bin',
      danger: true,
    });
    if (!ok) return false;
    trashFiles(paths, `🗑 ${plural(paths.length, 'file')}`);
    toast(`Moving ${plural(paths.length, 'file')} to the Recycle Bin`, { label: 'Undo', fn: () => undoLast() });
    return true;
  }

  async function acceptSuggestions() {
    const k = list.filter((f) => f.suggestion === 'keep');
    const d = list.filter((f) => f.suggestion === 'delete');
    const sum = (a) => fmtBytes(a.reduce((s, f) => s + f.size, 0));
    const ok = await confirmModal({
      title: 'Accept suggestions?',
      bodyHtml: `<p>For the ${plural(list.length, 'file')} in this list:</p>
        <p>💚 <b>${fmtNum(k.length)}</b> → Keep (${sum(k)})<br>🗑️ <b>${fmtNum(d.length)}</b> → Recycle Bin (${sum(d)})<br>🤔 ${fmtNum(list.length - k.length - d.length)} stay undecided</p>
        <p class="muted small">Suggestions are simple rules on file type and location. Skim the list first.</p>`,
      okText: 'Apply',
    });
    if (!ok) return;
    if (k.length) decideFiles(k.map((f) => f.path), 'keep', `♥ Keep ${plural(k.length, 'suggested file')}`);
    if (d.length) {
      trashFiles(d.map((f) => f.path), `🗑 ${plural(d.length, 'suggested file')}`);
      toast(`Moving ${plural(d.length, 'file')} to the Recycle Bin`, { label: 'Undo', fn: () => undoLast() });
    }
  }

  root.addEventListener('input', (e) => {
    if (e.target.id === 'q') {
      S.filter.q = e.target.value;
      refresh();
    }
  });
  root.addEventListener('change', (e) => {
    const id = e.target.id;
    if (['category', 'tag', 'suggestion', 'decision'].includes(id)) S.filter[id] = e.target.value;
    else if (id === 'minSize') S.filter.minSize = +e.target.value;
    else if (id === 'all') {
      selected = e.target.checked ? new Set(list.map((f) => f.path)) : new Set();
    } else return;
    refresh();
  });
  root.addEventListener('click', (e) => {
    const t = e.target;
    const row = t.closest('.trow');
    const sortEl = t.closest('[data-sort]');
    if (sortEl) {
      const k = sortEl.dataset.sort;
      S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : k === 'name' ? 1 : -1 };
      compute();
      layout();
      return;
    }
    if (row && t.closest('[data-set]')) {
      const f = list[+row.dataset.i];
      const v = t.closest('[data-set]').dataset.set;
      const cur = S.decisions[f.path];
      if (v === 'delete') {
        trashFiles([f.path], `🗑 ${f.name}`);
        toast(`Moving “${f.name}” to the Recycle Bin`, { label: 'Undo', fn: () => undoLast() });
      } else decideFiles([f.path], cur === v ? null : v, `${v} · ${f.name}`);
      return;
    }
    if (row && t.matches('[data-check]')) {
      const i = +row.dataset.i;
      const p = list[i].path;
      if (e.shiftKey && lastClicked >= 0) {
        const [a, b] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
        for (let j = a; j <= b; j++) selected.add(list[j].path);
      } else if (t.checked) selected.add(p);
      else selected.delete(p);
      lastClicked = i;
      drawBulk();
      drawRows();
      return;
    }
    if (row && e.detail === 2) {
      window.api.reveal(list[+row.dataset.i].path);
      return;
    }
    const b = t.closest('button');
    if (!b) return;
    if (b.id === 'clearFolder') {
      S.filter.folder = null;
      compute();
      layout();
    } else if (b.id === 'unselect') {
      selected.clear();
      refresh();
    } else if (b.id === 'swipeThese') go('swipe');
    else if (b.id === 'acceptSug') acceptSuggestions();
    else if (b.dataset.all) applyAll(b.dataset.all);
    else if (b.dataset.bulk) {
      const v = b.dataset.bulk === 'clear' ? null : b.dataset.bulk;
      const paths = [...selected];
      if (v === 'delete') {
        recycle(paths).then((ok) => ok && (selected.clear(), refresh()));
        return;
      }
      decideFiles(paths, v, `${b.dataset.bulk} · ${fmtNum(paths.length)} selected files`);
      selected.clear();
      refresh();
    }
  });

  const unsub = onChange(() => root.isConnected && refresh());
  compute();
  layout();
  const onResize = () => drawRows();
  window.addEventListener('resize', onResize);
  return () => {
    unsub();
    window.removeEventListener('resize', onResize);
  };
}
