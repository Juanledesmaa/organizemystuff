// Shared app state, decision logic and helpers.

export const S = {
  platform: 'win32',
  scan: null,
  roots: [],
  minSize: 1024 * 1024,
  includeSystem: false,
  decisions: {}, // file path -> 'keep' | 'delete' | 'skip'
  folderDecisions: {}, // folder path -> 'keep' | 'delete' ('delete' only while waiting to be trashed)
  trashed: { bytes: 0, count: 0, log: [] }, // what went to the Recycle Bin
  filter: { q: '', category: 'all', tag: 'all', decision: 'undecided', suggestion: 'all', folder: null, minSize: 0 },
  sort: { key: 'size', dir: -1 },
  undo: [],
  // derived
  byPath: new Map(),
  filesByDir: new Map(),
  folderLower: new Map(),
};

const listeners = new Set();
export const onChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export function emit(reason) {
  effCache.clear();
  listeners.forEach((fn) => fn(reason));
}

// ---------- formatting ----------
export function fmtBytes(n) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return (i === 0 ? n : n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)) + ' ' + u[i];
}
export const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
export const fmtNum = (n) => n.toLocaleString();
export const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`;
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
export function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}

// ---------- paths ----------
export const sep = () => (S.platform === 'win32' ? '\\' : '/');
export function dirname(p) {
  const i = p.lastIndexOf(sep());
  if (i < 0 || i === p.length - 1) return p;
  const d = p.slice(0, i);
  if (S.platform === 'win32' && /^[A-Za-z]:$/.test(d)) return d + '\\';
  return d || '/';
}
export function basename(p) {
  const s = p.endsWith(sep()) ? p.slice(0, -1) : p;
  return s.slice(s.lastIndexOf(sep()) + 1) || p;
}
export function ancestors(p) {
  const out = [];
  let cur = p;
  for (;;) {
    const d = dirname(cur);
    if (d === cur) break;
    out.push(d);
    cur = d;
  }
  return out;
}
export function isUnder(p, folder) {
  if (p === folder) return true;
  const f = folder.endsWith(sep()) ? folder : folder + sep();
  return p.startsWith(f);
}
export const mediaUrl = (p) => 'media://file/' + encodeURIComponent(p);

// ---------- scan indexes ----------
export function setScan(scan) {
  S.scan = scan;
  S.byPath = new Map();
  S.filesByDir = new Map();
  S.folderLower = new Map();
  if (!scan) return;
  for (const f of scan.files) {
    S.byPath.set(f.path, f);
    if (!S.filesByDir.has(f.dir)) S.filesByDir.set(f.dir, []);
    S.filesByDir.get(f.dir).push(f);
  }
  for (const k of Object.keys(scan.folders)) S.folderLower.set(k.toLowerCase(), k);
}

/** Paths of other existing copies of a file. */
export function dupesOf(f) {
  if (!f.dupGroup || !S.scan?.dupGroups?.[f.dupGroup]) return [];
  return S.scan.dupGroups[f.dupGroup].filter((p) => p !== f.path && S.byPath.has(p));
}

// ---------- decisions ----------
const effCache = new Map();

/** { d: 'keep'|'delete'|'skip'|null, src: 'file'|'folder'|null, folder? } */
export function effective(path) {
  let r = effCache.get(path);
  if (r) return r;
  const own = S.decisions[path];
  if (own === 'keep' || own === 'delete') r = { d: own, src: 'file' };
  else {
    for (const a of ancestors(path)) {
      const fd = S.folderDecisions[a];
      if (fd) {
        r = { d: fd, src: 'folder', folder: a };
        break;
      }
    }
    if (!r) r = own === 'skip' ? { d: 'skip', src: 'file' } : { d: null, src: null };
  }
  effCache.set(path, r);
  return r;
}

/** Effective decision for a folder: its own, or inherited from an ancestor folder. */
export function folderEffective(path) {
  if (S.folderDecisions[path]) return { d: S.folderDecisions[path], src: 'own' };
  for (const a of ancestors(path)) if (S.folderDecisions[a]) return { d: S.folderDecisions[a], src: 'inherited', folder: a };
  return { d: null };
}

let saveTimer;
export function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    window.api.saveState({
      roots: S.roots,
      minSize: S.minSize,
      includeSystem: S.includeSystem,
      decisions: S.decisions,
      folderDecisions: S.folderDecisions,
      trashed: S.trashed,
    });
  }, 300);
}

function apply(map, path, value) {
  if (value == null) delete map[path];
  else map[path] = value;
}

/** Set decision on many files (value null clears). Recorded as one undo step. */
export function decideFiles(paths, value, label) {
  const changes = paths.map((p) => ({ kind: 'file', path: p, prev: S.decisions[p] ?? null }));
  paths.forEach((p) => apply(S.decisions, p, value));
  const step = { label, changes };
  S.undo.push(step);
  if (S.undo.length > 500) S.undo.shift();
  persist();
  emit('decision');
  return step;
}

/** Set different values on many files as one undo step. entries: [[path, value], ...] */
export function decideMany(entries, label) {
  const changes = entries.map(([p]) => ({ kind: 'file', path: p, prev: S.decisions[p] ?? null }));
  entries.forEach(([p, v]) => apply(S.decisions, p, v));
  const step = { label, changes };
  S.undo.push(step);
  persist();
  emit('decision');
  return step;
}

export function decideFolder(path, value, label) {
  const step = { label, changes: [{ kind: 'folder', path, prev: S.folderDecisions[path] ?? null }] };
  S.undo.push(step);
  apply(S.folderDecisions, path, value);
  persist();
  emit('decision');
  return step;
}

/** Drop items that were moved to the Recycle Bin from the scan and from decisions. */
export function removePaths(paths) {
  if (!S.scan || !paths.length) return;
  const gone = new Set(paths);
  let bytes = 0;
  let count = 0;
  for (const p of paths) {
    const node = S.scan.folders[p];
    const size = node ? node.size : S.byPath.get(p)?.size || 0;
    const n = node ? node.count : 1;
    bytes += size;
    count += n;
    if (node) for (const k of Object.keys(S.scan.folders)) if (isUnder(k, p)) delete S.scan.folders[k];
    for (const a of ancestors(p)) {
      const f = S.scan.folders[a];
      if (f) {
        f.size -= size;
        f.count -= n;
      }
    }
    S.trashed.log.push({ path: p, size, at: Date.now() });
  }
  if (S.trashed.log.length > 5000) S.trashed.log.splice(0, S.trashed.log.length - 5000);
  S.trashed.bytes += bytes;
  S.trashed.count += count;
  const under = (x) => gone.has(x) || ancestors(x).some((a) => gone.has(a));
  S.scan.files = S.scan.files.filter((f) => !under(f.path));
  for (const n of Object.values(S.scan.folders)) n.children = n.children.filter((c) => S.scan.folders[c]);
  for (const k of Object.keys(S.decisions)) if (under(k)) delete S.decisions[k];
  for (const k of Object.keys(S.folderDecisions)) if (under(k)) delete S.folderDecisions[k];
  setScan(S.scan);
  persist();
  emit('trash');
}

export function undo() {
  const step = S.undo.pop();
  if (!step) return null;
  for (const c of step.changes.reverse()) apply(c.kind === 'file' ? S.decisions : S.folderDecisions, c.path, c.prev);
  persist();
  emit('decision');
  return step;
}

// ---------- filtering ----------
export function matches(f, filter, { ignoreDecision = false } = {}) {
  if (filter.folder && !isUnder(f.path, filter.folder)) return false;
  if (filter.category !== 'all' && f.category !== filter.category) return false;
  if (filter.tag !== 'all' && !f.tags.includes(filter.tag)) return false;
  if (filter.suggestion !== 'all' && f.suggestion !== filter.suggestion) return false;
  if (filter.minSize && f.size < filter.minSize) return false;
  if (filter.q) {
    const q = filter.q.toLowerCase();
    if (!f.path.toLowerCase().includes(q)) return false;
  }
  if (!ignoreDecision && filter.decision !== 'all') {
    const e = effective(f.path).d;
    if (filter.decision === 'undecided' ? e !== null : e !== filter.decision) return false;
  }
  return true;
}

export function sorted(list, sort = S.sort) {
  const k = sort.key;
  const dir = sort.dir;
  return list.sort((a, b) => {
    const va = k === 'name' ? a.name.toLowerCase() : a[k];
    const vb = k === 'name' ? b.name.toLowerCase() : b[k];
    return va < vb ? -dir : va > vb ? dir : 0;
  });
}

// ---------- totals & plans ----------
/** Folders marked `value` that don't inherit the same value from an ancestor. */
function topFolders(value) {
  return Object.entries(S.folderDecisions)
    .filter(([p, v]) => v === value && !ancestors(p).some((a) => S.folderDecisions[a] === value))
    .map(([p]) => p);
}

const folderSize = (p) => S.scan?.folders[p]?.size ?? 0;

export function totals() {
  const t = { keep: 0, delete: 0, skip: 0, undecided: 0, keepN: 0, deleteN: 0, skipN: 0, undecidedN: 0 };
  if (!S.scan) return t;
  for (const f of S.scan.files) {
    const e = effective(f.path);
    if (e.d === 'keep' || e.d === 'delete') {
      // inherited ones are counted via folder sizes below
      if (e.src === 'file') {
        t[e.d] += f.size;
        t[e.d + 'N']++;
      }
    } else if (e.d === 'skip') {
      t.skip += f.size;
      t.skipN++;
    } else {
      t.undecided += f.size;
      t.undecidedN++;
    }
  }
  for (const v of ['keep', 'delete']) {
    for (const p of topFolders(v)) {
      t[v] += folderSize(p);
      t[v + 'N']++;
    }
  }
  return t;
}

/** What to copy for backup. */
export function backupPlan() {
  const folders = Object.entries(S.folderDecisions)
    .filter(([p, v]) => v === 'keep' && folderEffectiveParent(p) !== 'keep')
    .map(([p]) => p);
  const files = Object.entries(S.decisions)
    .filter(([p, v]) => v === 'keep' && S.byPath.has(p) && inheritedFolder(p) !== 'keep')
    .map(([p]) => p);
  const exclude = [
    ...Object.entries(S.decisions).filter(([, v]) => v === 'delete').map(([p]) => p),
    ...Object.entries(S.folderDecisions).filter(([, v]) => v === 'delete').map(([p]) => p),
  ];
  const totalBytes = folders.reduce((s, p) => s + folderSize(p), 0) + files.reduce((s, p) => s + (S.byPath.get(p)?.size || 0), 0);
  return { files, folders, exclude, totalBytes };
}

function inheritedFolder(path) {
  for (const a of ancestors(path)) if (S.folderDecisions[a]) return S.folderDecisions[a];
  return null;
}
const folderEffectiveParent = inheritedFolder;

export const CATEGORIES = ['video', 'image', 'audio', 'document', 'archive', 'installer', 'code', 'data', 'system', 'other'];
export const CATEGORY_ICON = { video: '🎬', image: '🖼️', audio: '🎵', document: '📄', archive: '🗜️', installer: '💿', code: '💻', data: '🗄️', system: '⚙️', other: '📦' };
export const TAGS = {
  duplicate: { label: 'Duplicate', cls: 'warn' },
  safe: { label: 'Junk / temp', cls: 'bad' },
  reinstallable: { label: 'Re-downloadable', cls: 'bad' },
  personal: { label: 'Personal', cls: 'good' },
  critical: { label: 'Critical', cls: 'crit' },
  old: { label: 'Not touched in 3+ yrs', cls: 'muted' },
  huge: { label: 'Huge', cls: 'muted' },
};
