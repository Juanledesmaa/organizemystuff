import {
  S, onChange, effective, matches, decideFiles, decideFolder, dupesOf, ancestors, basename,
  fmtBytes, fmtDate, fmtNum, esc, plural, mediaUrl, CATEGORIES, CATEGORY_ICON, TAGS,
} from '../state.js';
import { modalOpen, confirmModal } from '../ui.js';
import { trashFiles, trashFolder, undoLast } from '../trash.js';

const WEB_IMG = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'avif']);
const WEB_VIDEO = new Set(['mp4', 'webm', 'm4v', 'mov', 'mkv', 'ogv']);
const WEB_AUDIO = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus']);
const TEXTISH = new Set(['txt', 'md', 'csv', 'log', 'json', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'js', 'ts', 'py', 'cs', 'java', 'swift', 'go', 'rs', 'html', 'css', 'sql', 'sh', 'ps1', 'bat', 'env']);
const ext = (n) => (n.includes('.') ? n.slice(n.lastIndexOf('.') + 1).toLowerCase() : '');

const SUGGEST = { keep: ['keep', '💚 Probably keep'], delete: ['delete', '🗑️ Probably safe to delete'], review: ['review', '🤔 Your call'] };

let includeSkipped = false;

export function render(root, { go }) {
  let deck = [];
  let counts = {};
  let skippedCount = 0;
  let selfChange = false;
  let busy = false;

  function rebuild() {
    deck = [];
    counts = {};
    skippedCount = 0;
    const f2 = { ...S.filter, category: 'all' };
    for (const f of S.scan.files) {
      if (!matches(f, f2, { ignoreDecision: true })) continue;
      const d = effective(f.path).d;
      if (d === 'skip') skippedCount++;
      if (!(d === null || (includeSkipped && d === 'skip'))) continue;
      counts[f.category] = (counts[f.category] || 0) + 1;
      if (S.filter.category === 'all' || f.category === S.filter.category) deck.push(f);
    }
    deck.sort((a, b) => b.size - a.size);
  }

  function layout() {
    const F = S.filter;
    const all = Object.values(counts).reduce((a, b) => a + b, 0);
    const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`;
    const left = deck.reduce((s, f) => s + f.size, 0);
    root.innerHTML = `
      <div class="swipe2">
        <div class="topbar">
          <select id="cat">${opt('all', `All types (${fmtNum(all)})`, F.category)}${CATEGORIES.filter((c) => counts[c]).map((c) => opt(c, `${CATEGORY_ICON[c]} ${c} (${fmtNum(counts[c])})`, F.category)).join('')}</select>
          <select id="tag">${opt('all', 'Any insight', F.tag)}${Object.entries(TAGS).map(([k, t]) => opt(k, t.label, F.tag)).join('')}</select>
          ${F.folder ? `<button class="chip on" data-clear="folder" title="${esc(F.folder)}">📁 ${esc(basename(F.folder))} ✕</button>` : ''}
          ${F.q ? `<button class="chip on" data-clear="q">🔎 ${esc(F.q)} ✕</button>` : ''}
          ${F.suggestion !== 'all' ? `<button class="chip on" data-clear="suggestion">${F.suggestion} ✕</button>` : ''}
          <span class="grow"></span>
          <span class="muted small"><b style="color:var(--text)">${fmtNum(deck.length)}</b> left · ${fmtBytes(left)}</span>
          <button class="btn sm ghost" id="rescan" title="Scan again">↻ Rescan</button>
        </div>
        <div class="deck" id="deck"></div>
        <div class="controls">
          <button class="round del" id="del" title="Move to Recycle Bin (←)">🗑</button>
          <button class="round small" id="undo" title="Undo (Z)">↶</button>
          <button class="round small" id="skip" title="Decide later (↓)">⤼</button>
          <button class="round keep" id="keep" title="Keep (→)">♥</button>
        </div>
        <div class="keys"><kbd>←</kbd> Recycle Bin &nbsp; <kbd>→</kbd> Keep &nbsp; <kbd>↓</kbd> Later &nbsp; <kbd>Z</kbd> Undo</div>
      </div>`;
    drawCards();
  }

  function cardHtml(f, behind) {
    const dupes = dupesOf(f);
    const tags = f.tags.filter((t) => TAGS[t] && t !== 'duplicate').slice(0, 3)
      .map((t) => `<span class="tag ${TAGS[t].cls}">${TAGS[t].label}</span>`).join('');
    let [sCls, sLabel] = SUGGEST[f.suggestion];
    let reason = f.reason;
    const keptCopy = dupes.find((p) => effective(p).d === 'keep');
    if (keptCopy) {
      [sCls, sLabel] = SUGGEST.delete;
      reason = 'You already kept another copy of this file.';
    } else if (dupes.length && f.suggestion !== 'keep') {
      [sCls, sLabel] = SUGGEST.delete;
      reason = `Same file exists in ${plural(dupes.length, 'other place')}.`;
    }
    const folderOpts = ancestors(f.path).slice(0, 6).map((p) => {
      const size = S.scan.folders[p]?.size;
      return `<option value="${esc(p)}">${esc(p)}${size ? ` (${fmtBytes(size)})` : ''}</option>`;
    }).join('');
    return `
      <div class="card ${behind ? 'behind' : ''}">
        <div class="stamp keep">KEEP</div><div class="stamp delete">RECYCLE</div>
        <div class="preview">${behind ? `<div class="big-ico">${CATEGORY_ICON[f.category]}</div>` : '<div class="big-ico">…</div>'}</div>
        <div class="card-body">
          <div class="size">${fmtBytes(f.size)}</div>
          <div class="fname select-text" title="${esc(f.name)}">${esc(f.name)}</div>
          <div class="fpath" title="${esc(f.dir)}"><a data-folder="${esc(f.dir)}" title="Only show files from this folder">${esc(f.dir)}</a> · ${fmtDate(f.mtime)}</div>
          <div class="suggest ${sCls}"><b>${sLabel}</b> <span class="muted">${esc(reason)}</span></div>
          ${tags}${dupes.length ? `<span class="tag warn">Duplicate ×${dupes.length + 1}</span>` : ''}
          <details class="more">
            <summary>More</summary>
            <div class="card-actions">
              <button class="btn sm" data-open>⤢ Open file</button>
              <button class="btn sm" data-reveal="${esc(f.path)}">📂 Show in folder</button>
            </div>
            ${dupes.length ? `<div class="dupes"><div class="row"><b class="grow">Other copies</b><button class="btn sm" data-verify>Check identical</button></div>
              ${dupes.map((p) => {
                const e = effective(p).d;
                return `<div class="d"><span class="badge ${e || 'skip'}">${e || '—'}</span><span class="grow mono">${esc(p)}</span><button class="btn ghost sm" data-reveal="${esc(p)}">📂</button></div>`;
              }).join('')}<div class="muted" data-verifyres></div></div>` : ''}
            <div class="card-actions">
              <span class="muted small">Whole folder:</span>
              <select data-folderpick>${folderOpts}</select>
              <button class="btn sm keep" data-foldkeep>Keep all</button>
              <button class="btn sm delete" data-folddel>🗑 Recycle all</button>
            </div>
          </details>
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
    } else showThumb();
  }

  function drawCards() {
    const el = root.querySelector('#deck');
    if (!deck.length) {
      const F = S.filter;
      const anyFilter = F.category !== 'all' || F.tag !== 'all' || F.folder || F.q || F.suggestion !== 'all';
      el.innerHTML = `<div class="empty"><div class="big">🎉</div><h2>All done here</h2>
        <p>${anyFilter ? 'Nothing left with these filters.' : 'Every file has a decision.'}</p>
        <div class="row" style="justify-content:center;flex-wrap:wrap">
          ${anyFilter ? '<button class="btn" data-clearall>Clear filters</button>' : ''}
          ${skippedCount && !includeSkipped ? `<button class="btn" data-showskipped>Review ${plural(skippedCount, 'skipped file')}</button>` : ''}
          <button class="btn" id="rescan2">↻ Rescan</button>
          <button class="btn primary" data-goreview>Back up kept files →</button></div></div>`;
      return;
    }
    el.innerHTML = (deck[1] ? cardHtml(deck[1], true) : '') + cardHtml(deck[0], false);
    const card = el.querySelector('.card:not(.behind)');
    loadPreview(card, deck[0]);
    attachDrag(card);
  }

  function attachDrag(card) {
    let sx = 0, sy = 0, dx = 0, dragging = false;
    const stampK = card.querySelector('.stamp.keep');
    const stampD = card.querySelector('.stamp.delete');
    card.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, select, a, video, audio, details, .fname')) return;
      dragging = true;
      sx = e.clientX;
      sy = e.clientY;
      card.setPointerCapture(e.pointerId);
      card.classList.add('dragging');
    });
    card.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dx = e.clientX - sx;
      card.style.transform = `translate(${dx}px, ${(e.clientY - sy) * 0.3}px) rotate(${dx / 22}deg)`;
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

  async function decide(value) {
    if (busy || !deck.length) return;
    const f = deck[0];
    if (value === 'delete' && f.tags.includes('critical')) {
      busy = true;
      const ok = await confirmModal({
        title: 'This looks important',
        bodyHtml: `<p><b>${esc(f.name)}</b> looks like a key, certificate or password database. Move it to the Recycle Bin anyway?</p>`,
        okText: 'Move to Recycle Bin',
        danger: true,
      });
      busy = false;
      if (!ok) return;
    }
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
      if (value === 'delete') trashFiles([f.path], `🗑 ${f.name}`);
      else decideFiles([f.path], value, `${value === 'keep' ? '♥' : '⤼'} ${f.name}`);
      selfChange = false;
      deck.shift();
      busy = false;
      refreshCount();
      drawCards();
    }, card ? 220 : 0);
  }

  function refreshCount() {
    const el = root.querySelector('.topbar .muted.small');
    if (el) el.innerHTML = `<b style="color:var(--text)">${fmtNum(deck.length)}</b> left · ${fmtBytes(deck.reduce((s, f) => s + f.size, 0))}`;
  }

  function setFilter(patch) {
    Object.assign(S.filter, patch);
    rebuild();
    layout();
  }

  root.addEventListener('change', (e) => {
    if (e.target.id === 'cat') setFilter({ category: e.target.value });
    if (e.target.id === 'tag') setFilter({ tag: e.target.value });
  });

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    const f = deck[0];
    const d = t.dataset;
    if (d.clear) setFilter({ [d.clear]: d.clear === 'suggestion' ? 'all' : d.clear === 'q' ? '' : null });
    else if ('clearall' in d) setFilter({ category: 'all', tag: 'all', folder: null, q: '', suggestion: 'all', minSize: 0 });
    else if ('showskipped' in d) {
      includeSkipped = true;
      rebuild();
      layout();
    } else if ('goreview' in d) go('review');
    else if (t.id === 'rescan' || t.id === 'rescan2') go('scan');
    else if (d.folder) setFilter({ folder: d.folder });
    else if (t.id === 'keep') decide('keep');
    else if (t.id === 'del') decide('delete');
    else if (t.id === 'skip') decide('skip');
    else if (t.id === 'undo') undoLast();
    else if ('open' in d) f && window.api.open(f.path);
    else if (d.reveal) window.api.reveal(d.reveal);
    else if ('foldkeep' in d) {
      const folder = root.querySelector('[data-folderpick]').value;
      decideFolder(folder, 'keep', `♥ Folder · ${basename(folder)}`);
    } else if ('folddel' in d) trashFolder(root.querySelector('[data-folderpick]').value);
    else if ('verify' in d && f) {
      const out = root.querySelector('[data-verifyres]');
      out.textContent = 'Reading full files…';
      const res = await window.api.verifyDupes([f.path, ...dupesOf(f)]);
      out.textContent = res.matching.includes(f.path)
        ? `✔ Identical to ${plural(res.matching.length - 1, 'other copy')}.`
        : '✖ Not identical, they only look alike.';
    }
  });

  function onKey(e) {
    if (modalOpen() || e.target.matches('input, select, textarea')) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'd') decide('keep');
    else if (k === 'ArrowLeft' || k === 'a') decide('delete');
    else if (k === 'ArrowDown' || k === 's') decide('skip');
    else if (k === 'z' || k === 'Z' || k === 'Backspace') undoLast();
    else if (k === 'o' && deck[0]) window.api.open(deck[0].path);
    else if (k === 'e' && deck[0]) window.api.reveal(deck[0].path);
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);

  const unsub = onChange((reason) => {
    if (selfChange || !root.isConnected) return;
    // a background trash finishing shouldn't reset the card you're looking at
    if (reason === 'trash') return refreshCount();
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
