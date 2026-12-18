const fs = require('fs');
const path = require('path');
const { analyze, isCritical } = require('./insights');

// Skipped when found directly under a drive root (unless system folders are included).
const SYSTEM_AT_ROOT = new Set([
  'windows', 'program files', 'program files (x86)', 'programdata', 'recovery', 'perflogs', 'msocache',
  '$windows.~bt', '$windows.~ws', '$winreagent', 'config.msi', 'pagefile.sys', 'hiberfil.sys', 'swapfile.sys',
  'dumpstack.log', 'dumpstack.log.tmp',
]);
// Always skipped wherever they appear.
const ALWAYS_SKIP = new Set(['$recycle.bin', 'system volume information']);

const FOLDER_MIN = 1024 * 1024; // folders smaller than this are not sent to the UI

function isAtDriveRoot(p) {
  return path.dirname(p) === path.parse(p).root;
}

/**
 * Walk the given roots.
 * opts: { minSize, includeSystem }
 * Returns { files, folders, stats }.
 *   files:   [{ path, name, dir, size, mtime, category, tags, suggestion, reason }]
 *   folders: { [path]: { size, count, parent, children: [] } }
 */
async function scan(roots, opts, onProgress, isCancelled) {
  const minSize = opts.minSize ?? 1024 * 1024;
  const includeSystem = !!opts.includeSystem;
  const now = Date.now();

  const files = [];
  const dirs = new Map(); // path -> { size, count, parent }
  const stats = { filesSeen: 0, bytesSeen: 0, dirsSeen: 0, errors: 0 };
  const queue = roots.map((r) => ({ dir: path.resolve(r), parent: null }));
  let lastEmit = 0;
  let current = '';

  const emit = (force) => {
    const t = Date.now();
    if (!force && t - lastEmit < 150) return;
    lastEmit = t;
    onProgress({ phase: 'scan', ...stats, listed: files.length, current });
  };

  async function processDir({ dir, parent }) {
    if (dirs.has(dir)) return;
    const node = { size: 0, count: 0, parent };
    dirs.set(dir, node);
    stats.dirsSeen++;
    current = dir;

    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      stats.errors++;
      return;
    }

    const fileEntries = [];
    for (const e of entries) {
      const lower = e.name.toLowerCase();
      if (ALWAYS_SKIP.has(lower)) continue;
      const full = path.join(dir, e.name);
      if (!includeSystem && SYSTEM_AT_ROOT.has(lower) && isAtDriveRoot(full)) continue;
      if (e.isSymbolicLink()) continue; // also skips Windows junctions, avoids loops
      if (e.isDirectory()) queue.push({ dir: full, parent: dir });
      else if (e.isFile()) fileEntries.push(e);
    }

    // stat files in small batches
    for (let i = 0; i < fileEntries.length; i += 64) {
      const batch = fileEntries.slice(i, i + 64);
      await Promise.all(
        batch.map(async (e) => {
          const full = path.join(dir, e.name);
          let st;
          try {
            st = await fs.promises.lstat(full);
          } catch {
            stats.errors++;
            return;
          }
          stats.filesSeen++;
          stats.bytesSeen += st.size;
          node.size += st.size;
          node.count++;
          if (st.size >= minSize || isCritical(e.name)) {
            const f = { path: full, name: e.name, dir, size: st.size, mtime: st.mtimeMs };
            Object.assign(f, analyze(f, now));
            files.push(f);
          }
        })
      );
      emit();
    }
  }

  // N workers pulling directories off a shared queue
  const WORKERS = 12;
  let active = 0;
  await new Promise((resolve) => {
    const pump = () => {
      if (isCancelled()) {
        if (active === 0) resolve();
        return;
      }
      while (active < WORKERS && queue.length) {
        const job = queue.pop();
        active++;
        processDir(job)
          .catch(() => stats.errors++)
          .finally(() => {
            active--;
            emit();
            pump();
          });
      }
      if (active === 0 && queue.length === 0) resolve();
    };
    pump();
  });

  // Propagate sizes bottom-up (deepest first).
  const ordered = [...dirs.keys()].sort((a, b) => b.length - a.length);
  for (const d of ordered) {
    const n = dirs.get(d);
    if (n.parent && dirs.has(n.parent)) {
      const p = dirs.get(n.parent);
      p.size += n.size;
      p.count += n.count;
    }
  }

  const folders = {};
  for (const [d, n] of dirs) {
    if (n.size < FOLDER_MIN && n.parent) continue;
    folders[d] = { size: n.size, count: n.count, parent: n.parent, children: [] };
  }
  for (const [d, n] of Object.entries(folders)) {
    if (n.parent && folders[n.parent]) folders[n.parent].children.push(d);
  }

  emit(true);
  return { files, folders, stats, cancelled: isCancelled() };
}

module.exports = { scan };
