import {
  S, onChange, effective, matches, decideFiles, decideFolder, undo, dupesOf, ancestors, basename, dirname,
  fmtBytes, fmtDate, fmtNum, esc, mediaUrl, CATEGORIES, CATEGORY_ICON, TAGS,
} from '../state.js';
import { toast, modalOpen } from '../ui.js';

const WEB_IMG = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'avif']);
const WEB_VIDEO = new Set(['mp4', 'webm', 'm4v', 'mov', 'mkv', 'ogv']);
const WEB_AUDIO = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus']);
const TEXTISH = new Set(['txt', 'md', 'csv', 'log', 'json', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'js', 'ts', 'py', 'cs', 'java', 'swift', 'go', 'rs', 'html', 'css', 'sql', 'sh', 'ps1', 'bat', 'env']);
const ext = (n) => (n.includes('.') ? n.slice(n.lastIndexOf('.') + 1).toLowerCase() : '');

const SUGGEST_LABEL = { keep: '💚 Likely worth keeping', delete: '🗑️ Likely safe to delete', review: '🤔 Your call' };

let includeSkipped = false;

export function render(root, { go }) {
  let deck = [];
  let counts = {};
  let selfChange = false;
  let busy = false;

  function rebuild() {
    const base = S.scan.files.filter((f) => matches(f, S.filter, { ignoreDecision: true }));
    deck = base.filter((f) => {
      const d = effective(f.path).d;
      return d === null || (includeSkipped && d === 'skip');
    });
    deck.sort((a, b) => b.size - a.size);
    // counts per category for the chips (ignoring the category filter itself)
    counts = {};
    const f2 = { ...S.filter, category: 'all' };
    for (const f of S.scan.files) {
      if (!matches(f, f2, { ignoreDecision: true })) continue;
      const d = effective(f.path).d;
      if (d === null || (includeSkipped && d === 'skip')) counts[f.category] = (counts[f.category] || 0) + 1;
    }
  }

  function layout() {
    const F = S.filter;
    const allCount = Object.values(counts).reduce((a, b) => a + b, 0);
    root.innerHTML = `
      <div class="swipe">
        <div class="deck-area">
          <div class="filterbar">
            <button class="chip ${F.category === 'all' ? 'on' : ''}" data-cat="all">All ${fmtNum(allCount)}</button>
            ${CATEGORIES.filter((c) => counts[c]).map((c) => `<button class="chip ${F.category === c ? 'on' : ''}" data-cat="${c}">${CATEGORY_ICON[c]} ${c} <span class="muted">${fmtNum(counts[c])}</span></button>`).join('')}
          </div>
          <div class="filterbar">
            ${Object.entries(TAGS).map(([k, t]) => `<button class="chip ${F.tag === k ? 'on' : ''}" data-tag="${k}">${t.label}</button>`).join('')}
            ${F.folder ? `<button class="chip on" data-clearfolder>📁 ${esc(basename(F.folder))} ✕</button>` : ''}
            ${F.q ? `<button class="chip on" data-clearq>🔎 “${esc(F.q)}” ✕</button>` : ''}
            ${F.suggestion !== 'all' ? `<button class="chip on" data-clearsug>Suggestion: ${F.suggestion} ✕</button>` : ''}
          </div>
          <div class="deck" id="deck"></div>
          <div class="controls">
            <button class="round small" id="undo" title="Undo (Z)">↶</button>
            <button class="round del" id="del" title="Delete (←)">✕</button>
            <button class="round small" id="skip" title="Skip for now (↓)">⤼</button>
            <button class="round keep" id="keep" title="Keep (→)">♥</button>
            <button class="round small" id="open" title="Open file (O)">⤢</button>
          </div>
          <div class="keys"><kbd>←</kbd> delete · <kbd>→</kbd> keep · <kbd>↓</kbd> skip · <kbd>Z</kbd> undo · <kbd>O</kbd> open · <kbd>E</kbd> show in folder · <kbd>Shift</kbd>+<kbd>←/→</kbd> whole folder</div>
        </div>
        <div class="side">
          <div class="panel" id="deckinfo"></div>
          <div class="panel"><h2>Recent</h2><div id="recent" class="small"></div></div>
          <div class="panel small muted">
            <label class="row"><input type="checkbox" id="incSkip" ${includeSkipped ? 'checked' : ''}/> Show skipped files again</label>
            <p style="margin:10px 0 0">Nothing is deleted while swiping. You'll confirm everything in <a href="#" id="toReview" style="color:var(--accent)">Review</a>.</p>
          </div>
        </div>
      </div>`;
    drawCards();
  }

  function drawInfo() {
    const left = deck.reduce((s, f) => s + f.size, 0);
    const reviewed = S.scan.files.filter((f) => effective(f.path).d && effective(f.path).d !== 'skip').length;
    const pct = S.scan.files.length ? (reviewed / S.scan.files.length) * 100 : 0;
    root.querySelector('#deckinfo').innerHTML = `
      <h2>This deck</h2>
      <div><b style="font-size:20px">${fmtNum(deck.length)}</b> <span class="muted">files left · ${fmtBytes(left)}</span></div>
      <div class="bar" style="margin:12px 0 6px"><i style="width:${pct.toFixed(1)}%"></i></div>
      <div class="muted small">${fmtNum(reviewed)} of ${fmtNum(S.scan.files.length)} files decided overall</div>`;
    const rec = S.undo.slice(-8).reverse();
    root.querySelector('#recent').innerHTML = rec.length
      ? rec.map((s) => `<div style="padding:3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.label || '')}</div>`).join('')
      : '<span class="muted">Nothing yet.</span>';
  }

  function cardHtml(f, behind) {
    const dupes = dupesOf(f);
    const tags = f.tags.map((t) => (TAGS[t] ? `<span class="tag ${TAGS[t].cls}">${TAGS[t].label}${t === 'duplicate' ? ` ×${dupes.length + 1}` : ''}</span>` : '')).join('');
    let suggestion = f.suggestion;
    let reason = f.reason;
    const keptCopy = dupes.find((p) => effective(p).d === 'keep');
    if (keptCopy) {
      suggestion = 'delete';
      reason = 'Another copy is already marked Keep, so this one is redundant.';
    } else if (dupes.length && f.suggestion !== 'keep') {
      reason = `Same content exists in ${dupes.length} other place${dupes.length > 1 ? 's' : ''}. Keeping one copy is enough.`;
      suggestion = 'delete';
    }
    const parts = ancestors(f.path).reverse();
    const crumbs = parts.map((p) => `<a data-folder="${esc(p)}" title="Swipe only this folder">${esc(basename(p))}</a>`).join(' › ');
    const folderOpts = ancestors(f.path)
      .slice(0, 6)
      .map((p) => {
        const size = S.scan.folders[p]?.size;
        return `<option value="${esc(p)}">${esc(p)}${size ? ` (${fmtBytes(size)})` : ''}</option>`;
      })
      .join('');
    return `
      <div class="card ${behind ? 'behind' : ''}" data-path="${esc(f.path)}">
        <div class="stamp keep">KEEP</div><div class="stamp delete">DELETE</div>
        <div class="preview">${behind ? `<div class="big-ico">${CATEGORY_ICON[f.category]}</div>` : '<div class="big-ico">…</div>'}</div>
        <div class="card-body">
          <div class="row"><div class="size grow">${fmtBytes(f.size)}</div><span class="muted small">${CATEGORY_ICON[f.category]} ${f.category} · modified ${fmtDate(f.mtime)}</span></div>
          <div class="fname select-text">${esc(f.name)}</div>
          <div class="fpath">${crumbs}</div>
          <div class="suggest ${suggestion}"><b>${SUGGEST_LABEL[suggestion]}</b> <span class="muted">· ${esc(reason)}</span></div>
          <div>${tags}</div>
          ${dupes.length ? `<div class="dupes"><div class="row"><b class="grow">Other copies</b><button class="btn sm" data-verify>Verify identical</button></div>
            ${dupes.map((p) => {
              const e = effective(p).d;
              return `<div class="d"><span class="badge ${e || 'skip'}">${e || 'undecided'}</span><span class="grow mono">${esc(p)}</span><button class="btn ghost sm" data-reveal="${esc(p)}">Show</button></div>`;
            }).join('')}<div class="muted" data-verifyres></div></div>` : ''}
          <div class="card-actions">
            <button class="btn sm" data-reveal="${esc(f.path)}">📂 Show in folder</button>
            <button class="btn sm" data-open>⤢ Open</button>
          </div>
          <div class="card-actions">
            <select data-folderpick style="max-width:330px;font-size:12px;padding:3px 6px">${folderOpts}</select>
            <button class="btn sm keep" data-foldkeep>Keep folder</button>
            <button class="btn sm delete" data-folddel>Delete folder</button>
          </div>
        </div>
      </div>`;
  }

  async function loadPreview(card, f) {
    const box = card.querySelector('.preview');
    const e = ext(f.name);
    const still = () => card.isConnected;
    const showThumb = async () => {
      const url = await window.api.thumb(f.path);
      if (!still()) return;
      box.innerHTML = url ? `<img src="${url}">` : `<div class="big-ico">${CATEGORY_ICON[f.category]}</div>`;
    };
    if (WEB_IMG.has(e)) {
      box.innerHTML = `<img src="${mediaUrl(f.path)}">`;
      box.querySelector('img').onerror = showThumb;
    } else if (WEB_VIDEO.has(e)) {
      box.innerHTML = `<video src="${mediaUrl(f.path)}" muted autoplay loop controls preload="metadata"></video>`;
      box.querySelector('video').onerror = showThumb;
    } else if (WEB_AUDIO.has(e)) {
      box.innerHTML = `<div style="text-align:center"><div class="big-ico">🎵</div><audio src="${mediaUrl(f.path)}" controls preload="none"></audio></div>`;
    } else if (TEXTISH.has(e)) {
      const txt = await window.api.peek(f.path);
      if (!still()) return;
      if (txt != null) box.innerHTML = `<pre>${esc(txt)}</pre>`;
      else showThumb();
    } else {
      showThumb();
    }
  }

  function drawCards() {
    const el = root.querySelector('#deck');
    drawInfo();
    if (!deck.length) {
      const anyFilter = S.filter.category !== 'all' || S.filter.tag !== 'all' || S.filter.folder || S.filter.q || S.filter.suggestion !== 'all';
      el.innerHTML = `<div class="empty"><div class="big">🎉</div><h2>Nothing left in this deck</h2>
        <p>${anyFilter ? 'Clear the filters to see the rest.' : 'Every listed file has a decision.'}</p>
        <div class="row" style="justify-content:center">${anyFilter ? '<button class="btn" data-clearall>Clear filters</button>' : ''}<button class="btn primary" data-goreview>Go to Review</button></div></div>`;
      return;
    }
    el.innerHTML = (deck[1] ? cardHtml(deck[1], true) : '') + cardHtml(deck[0], false);
    const card = el.querySelector('.card:not(.behind)');
    loadPreview(card, deck[0]);
    attachDrag(card);
  }

  function attachDrag(card) {
    let sx = 0;
    let sy = 0;
    let dx = 0;
    let dragging = false;
    const stampK = card.querySelector('.stamp.keep');
    const stampD = card.querySelector('.stamp.delete');
    card.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, select, a, video, audio, .dupes, .fname')) return;
      dragging = true;
      sx = e.clientX;
      sy = e.clientY;
      card.setPointerCapture(e.pointerId);
      card.classList.add('dragging');
    });
    card.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dx = e.clientX - sx;
      const dy = e.clientY - sy;
      card.style.transform = `translate(${dx}px, ${dy * 0.3}px) rotate(${dx / 22}deg)`;
      stampK.style.opacity = Math.max(0, Math.min(1, dx / 120));
      stampD.style.opacity = Math.max(0, Math.min(1, -dx / 120));
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      card.classList.remove('dragging');
      if (dx > 120) decide('keep');
      else if (dx < -120) decide('delete');
      else {
        card.classList.add('reset');
        card.style.transform = '';
        stampK.style.opacity = stampD.style.opacity = 0;
        setTimeout(() => card.classList.remove('reset'), 200);
      }
      dx = 0;
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  }

  function decide(value) {
    if (busy || !deck.length) return;
    const f = deck[0];
    const card = root.querySelector('.card:not(.behind)');
    busy = true;
    const dir = value === 'keep' ? 1 : value === 'delete' ? -1 : 0;
    if (card) {
      card.querySelector('video')?.pause();
      card.classList.add('fly');
      card.style.transform = dir ? `translate(${dir * 700}px, 40px) rotate(${dir * 25}deg)` : 'translateY(500px)';
      if (dir > 0) card.querySelector('.stamp.keep').style.opacity = 1;
      if (dir < 0) card.querySelector('.stamp.delete').style.opacity = 1;
    }
    setTimeout(() => {
      selfChange = true;
      const verb = value === 'keep' ? '♥ Keep' : value === 'delete' ? '✕ Delete' : '⤼ Skip';
      decideFiles([f.path], value, `${verb} · ${f.name}`);
      selfChange = false;
      deck.shift();
      busy = false;
      drawCards();
    }, card ? 220 : 0);
  }

  function folderDecision(value, folder) {
    const f = deck[0];
    if (!f) return;
    folder = folder || root.querySelector('[data-folderpick]')?.value || f.dir;
    decideFolder(folder, value, `${value === 'keep' ? '♥ Keep' : '✕ Delete'} folder · ${basename(folder)}`);
    toast(`${value === 'keep' ? 'Keeping' : 'Deleting'} everything in “${basename(folder)}”`, { label: 'Undo', fn: () => undo() });
  }

  function setFilter(patch) {
    Object.assign(S.filter, patch);
    rebuild();
    layout();
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    const f = deck[0];
    if (t.dataset.cat) setFilter({ category: t.dataset.cat });
    else if (t.dataset.tag) setFilter({ tag: S.filter.tag === t.dataset.tag ? 'all' : t.dataset.tag });
    else if (t.hasAttribute('data-clearfolder')) setFilter({ folder: null });
    else if (t.hasAttribute('data-clearq')) setFilter({ q: '' });
    else if (t.hasAttribute('data-clearsug')) setFilter({ suggestion: 'all' });
    else if (t.hasAttribute('data-clearall')) setFilter({ category: 'all', tag: 'all', folder: null, q: '', suggestion: 'all', minSize: 0 });
    else if (t.hasAttribute('data-goreview') || t.id === 'toReview') {
      e.preventDefault();
      go('review');
    } else if (t.dataset.folder) setFilter({ folder: t.dataset.folder });
    else if (t.id === 'keep') decide('keep');
    else if (t.id === 'del') decide('delete');
    else if (t.id === 'skip') decide('skip');
    else if (t.id === 'undo') doUndo();
    else if (t.id === 'open' || t.hasAttribute('data-open')) f && window.api.open(f.path);
    else if (t.dataset.reveal) window.api.reveal(t.dataset.reveal);
    else if (t.hasAttribute('data-foldkeep')) folderDecision('keep');
    else if (t.hasAttribute('data-folddel')) folderDecision('delete');
    else if (t.hasAttribute('data-verify') && f) {
      const out = root.querySelector('[data-verifyres]');
      out.textContent = 'Reading full files…';
      const res = await window.api.verifyDupes([f.path, ...dupesOf(f)]);
      const same = res.matching.includes(f.path);
      out.innerHTML = same
        ? `✔ Byte-for-byte identical to ${res.matching.length - 1} other cop${res.matching.length > 2 ? 'ies' : 'y'}.`
        : '✖ Not identical, these only look alike. Review each one.';
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'incSkip') {
      includeSkipped = e.target.checked;
      rebuild();
      layout();
    }
  });

  function doUndo() {
    const step = undo();
    if (step) toast('Undid: ' + step.label);
  }

  function onKey(e) {
    if (modalOpen() || e.target.matches('input, select, textarea')) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'd') e.shiftKey ? folderDecision('keep', deck[0]?.dir) : decide('keep');
    else if (k === 'ArrowLeft' || k === 'a') e.shiftKey ? folderDecision('delete', deck[0]?.dir) : decide('delete');
    else if (k === 'ArrowDown' || k === 's') decide('skip');
    else if (k === 'z' || k === 'Z' || k === 'Backspace') doUndo();
    else if (k === 'o' && deck[0]) window.api.open(deck[0].path);
    else if (k === 'e' && deck[0]) window.api.reveal(deck[0].path);
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);

  const unsub = onChange(() => {
    if (selfChange || !root.isConnected) return;
    rebuild();
    layout();
  });

  rebuild();
  layout();
  return () => {
    document.removeEventListener('keydown', onKey);
    unsub();
  };
}
