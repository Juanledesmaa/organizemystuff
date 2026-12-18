const fs = require('fs');
const crypto = require('crypto');

const SAMPLE = 256 * 1024;

async function sampleHash(file) {
  const fh = await fs.promises.open(file.path, 'r');
  try {
    const h = crypto.createHash('sha1');
    h.update(String(file.size));
    if (file.size <= SAMPLE * 3) {
      const buf = Buffer.alloc(file.size);
      await fh.read(buf, 0, file.size, 0);
      h.update(buf);
    } else {
      const buf = Buffer.alloc(SAMPLE);
      for (const pos of [0, Math.floor(file.size / 2) - SAMPLE / 2, file.size - SAMPLE]) {
        const { bytesRead } = await fh.read(buf, 0, SAMPLE, pos);
        h.update(buf.subarray(0, bytesRead));
      }
    }
    return h.digest('hex');
  } finally {
    await fh.close();
  }
}

function fullHash(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(p)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    })
  );
}

/**
 * Groups files with identical size + sampled content. Mutates files: sets dupGroup on members.
 * Returns { [groupId]: [paths] }
 */
async function findDuplicates(files, onProgress, isCancelled) {
  const bySize = new Map();
  for (const f of files) {
    if (f.size === 0) continue;
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  const candidates = [...bySize.values()].filter((g) => g.length > 1).flat();
  const byHash = new Map();
  let done = 0;
  await pool(candidates, 8, async (f) => {
    if (isCancelled()) return;
    try {
      const h = await sampleHash(f);
      if (!byHash.has(h)) byHash.set(h, []);
      byHash.get(h).push(f);
    } catch {
      /* unreadable, ignore */
    }
    done++;
    if (done % 20 === 0) onProgress({ phase: 'dupes', done, total: candidates.length });
  });

  const groups = {};
  let id = 0;
  for (const g of byHash.values()) {
    if (g.length < 2) continue;
    const gid = 'g' + id++;
    groups[gid] = g.map((f) => f.path);
    for (const f of g) {
      f.dupGroup = gid;
      if (!f.tags.includes('duplicate')) f.tags.push('duplicate');
    }
  }
  onProgress({ phase: 'dupes', done: candidates.length, total: candidates.length });
  return groups;
}

/** Full-content check for one group. Returns paths that really match the first readable file. */
async function verifyGroup(paths) {
  const hashes = {};
  for (const p of paths) {
    try {
      hashes[p] = await fullHash(p);
    } catch {
      hashes[p] = null;
    }
  }
  const counts = {};
  for (const h of Object.values(hashes)) if (h) counts[h] = (counts[h] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return { hashes, matching: best && best[1] > 1 ? paths.filter((p) => hashes[p] === best[0]) : [] };
}

module.exports = { findDuplicates, verifyGroup };
