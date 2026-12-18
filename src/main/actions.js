const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

/** Where a source path lands inside the backup folder: <dest>/<drive>/<rest of path> */
function destFor(dest, p) {
  const { root } = path.parse(p);
  const drive = root.replace(/[:\\/]/g, '') || 'root';
  return path.join(dest, drive, p.slice(root.length));
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function copyOne(src, dst, st) {
  try {
    const existing = await fs.promises.stat(dst);
    if (existing.size === st.size) return 'skipped'; // already backed up (lets you resume)
  } catch {
    /* not there yet */
  }
  await fs.promises.mkdir(path.dirname(dst), { recursive: true });
  await fs.promises.copyFile(src, dst);
  await fs.promises.utimes(dst, st.atime, st.mtime).catch(() => {});
  return 'copied';
}

/**
 * plan: { files: [path], folders: [path], exclude: [path], totalBytes }
 */
async function backup(plan, dest, onProgress, isCancelled) {
  const exclude = new Set(plan.exclude);
  const result = { copied: 0, skipped: 0, failed: [], bytes: 0 };
  for (const src of [...plan.files, ...plan.folders]) {
    if (isInside(dest, src)) throw new Error(`Backup folder is inside "${src}", pick a folder outside what you're backing up.`);
  }
  let last = 0;
  const tick = (current, force) => {
    const t = Date.now();
    if (!force && t - last < 150) return;
    last = t;
    onProgress({ ...result, failed: result.failed.length, total: plan.totalBytes, current });
  };

  async function copyFile(src) {
    if (isCancelled()) return;
    try {
      const st = await fs.promises.stat(src);
      const r = await copyOne(src, destFor(dest, src), st);
      result[r]++;
      result.bytes += st.size;
    } catch (e) {
      result.failed.push({ path: src, error: e.message });
    }
    tick(src);
  }

  async function copyTree(dir) {
    if (isCancelled() || exclude.has(dir)) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
      result.failed.push({ path: dir, error: e.message });
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (exclude.has(full) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) await copyTree(full);
      else if (e.isFile()) await copyFile(full);
    }
  }

  for (const f of plan.folders) await copyTree(f);
  for (const f of plan.files) await copyFile(f);
  tick('', true);
  return { ...result, cancelled: isCancelled() };
}

/** plan: { items: [path] } — moves each to the Recycle Bin. */
async function trash(plan, allowedRoots, onProgress, isCancelled) {
  const result = { trashed: [], failed: [] };
  let i = 0;
  for (const p of plan.items) {
    if (isCancelled()) break;
    i++;
    if (!allowedRoots.some((r) => isInside(p, r)) || allowedRoots.includes(p)) {
      result.failed.push({ path: p, error: 'Outside the scanned folders, not touched.' });
      continue;
    }
    try {
      await shell.trashItem(p);
      result.trashed.push(p);
    } catch (e) {
      result.failed.push({ path: p, error: e.message });
    }
    onProgress({ done: i, total: plan.items.length, current: p });
  }
  return { ...result, cancelled: isCancelled() };
}

module.exports = { backup, trash, isInside };
