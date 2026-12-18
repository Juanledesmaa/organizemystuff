const { app, BrowserWindow, ipcMain, dialog, shell, protocol, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const store = require('./store');
const { scan } = require('./scanner');
const { findDuplicates, verifyGroup } = require('./duplicates');
const { backup, trash, isInside } = require('./actions');

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { secure: true, standard: true, supportFetchAPI: true, stream: true, bypassCSP: true } },
]);

let win;
let current = store.loadScan(); // last scan result
let knownPaths = new Set((current?.files || []).map((f) => f.path));
let cancelFlag = false;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#0f1115',
    title: 'Organize My Stuff',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // never navigate the app window anywhere else
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Serves previews of scanned files only, with Range support so videos can seek.
function registerMediaProtocol() {
  protocol.handle('media', async (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname.slice(1));
    if (!knownPaths.has(p)) return new Response('Not found', { status: 404 });
    let st;
    try {
      st = await fs.promises.stat(p);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    const range = req.headers.get('range');
    const m = range && /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(parseInt(m[2], 10), st.size - 1) : st.size - 1;
      const stream = Readable.toWeb(fs.createReadStream(p, { start, end }));
      return new Response(stream, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
        },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(p)), {
      headers: { 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes' },
    });
  });
}

function dedupeRoots(roots) {
  const resolved = [...new Set(roots.map((r) => path.resolve(r)))];
  return resolved.filter((r) => !resolved.some((o) => o !== r && isInside(r, o)));
}

function listDrives() {
  if (process.platform !== 'win32') return [os.homedir(), '/'];
  const out = [];
  for (let c = 65; c <= 90; c++) {
    const d = String.fromCharCode(c) + ':\\';
    try {
      fs.accessSync(d);
      out.push(d);
    } catch {
      /* no drive */
    }
  }
  return out;
}

function checklist() {
  const home = os.homedir();
  const local = path.join(home, 'AppData', 'Local');
  const roaming = path.join(home, 'AppData', 'Roaming');
  const items = [
    ['Desktop', path.join(home, 'Desktop'), 'Files people leave on the desktop and forget.'],
    ['Documents', path.join(home, 'Documents'), 'Office files, app projects, some game saves.'],
    ['Downloads', path.join(home, 'Downloads'), 'Mostly re-downloadable, but check for one-offs.'],
    ['Pictures', path.join(home, 'Pictures'), 'Photos and screenshots.'],
    ['Videos', path.join(home, 'Videos'), 'Recordings and clips.'],
    ['Music', path.join(home, 'Music'), 'Local music library.'],
    ['Saved Games', path.join(home, 'Saved Games'), 'Game saves not synced to the cloud.'],
    ['My Games', path.join(home, 'Documents', 'My Games'), 'Game saves and configs.'],
    ['SSH keys', path.join(home, '.ssh'), 'Keys for servers/GitHub. Tiny but critical.'],
    ['OneDrive', path.join(home, 'OneDrive'), 'Online-only files are not on disk: make sure everything is synced.'],
    ['Chrome profile', path.join(local, 'Google', 'Chrome', 'User Data'), 'Turn on sync or export bookmarks/passwords first.'],
    ['Edge profile', path.join(local, 'Microsoft', 'Edge', 'User Data'), 'Turn on sync or export bookmarks/passwords first.'],
    ['Brave profile', path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data'), 'Turn on sync or export bookmarks/passwords first.'],
    ['Firefox profiles', path.join(roaming, 'Mozilla', 'Firefox', 'Profiles'), 'Sign in to Firefox sync or copy the profile.'],
    ['App settings (Roaming)', roaming, 'Settings/data of many apps (Discord, VS Code, OBS, ...).'],
    ['User fonts', path.join(local, 'Microsoft', 'Windows', 'Fonts'), 'Fonts you installed yourself.'],
    ['Outlook data files', path.join(home, 'Documents', 'Outlook Files'), '.pst/.ost mail archives.'],
    ['Steam saves', 'C:\\Program Files (x86)\\Steam\\userdata', 'Local saves of games without Steam Cloud.'],
  ];
  const out = items.map(([label, p, hint]) => ({ label, path: p, hint, exists: fs.existsSync(p) }));
  // WSL distributions
  try {
    const pk = path.join(local, 'Packages');
    for (const n of fs.readdirSync(pk)) {
      if (/^CanonicalGroupLimited|^TheDebianProject|WSL/i.test(n)) {
        out.push({ label: `WSL: ${n.split('.')[1] || n}`, path: path.join(pk, n), hint: 'Export with "wsl --export <distro> file.tar" before formatting.', exists: true });
      }
    }
  } catch {
    /* not windows / no packages */
  }
  return out;
}

function allowedRoots() {
  return current?.roots || [];
}

function ancestors(p) {
  const out = [];
  let cur = path.dirname(p);
  while (cur !== p) {
    out.push(cur);
    p = cur;
    cur = path.dirname(cur);
  }
  return out;
}

function removeTrashed(paths) {
  if (!current || !paths.length) return;
  const fileSize = new Map(current.files.map((f) => [f.path, f.size]));
  const gone = new Set(paths);
  for (const g of paths) {
    const node = current.folders[g];
    const size = node ? node.size : fileSize.get(g) || 0;
    const count = node ? node.count : 1;
    if (node) for (const k of Object.keys(current.folders)) if (isInside(k, g)) delete current.folders[k];
    for (const a of ancestors(g)) {
      const n = current.folders[a];
      if (n) {
        n.size -= size;
        n.count -= count;
      }
    }
  }
  current.files = current.files.filter((f) => !gone.has(f.path) && !ancestors(f.path).some((a) => gone.has(a)));
  for (const n of Object.values(current.folders)) n.children = n.children.filter((c) => current.folders[c]);
  knownPaths = new Set(current.files.map((f) => f.path));
  scheduleScanSave();
}

let scanSaveTimer = null;
function scheduleScanSave() {
  clearTimeout(scanSaveTimer);
  scanSaveTimer = setTimeout(() => {
    scanSaveTimer = null;
    if (current) store.saveScan(current);
  }, 1500);
}
function flushScanSave() {
  if (scanSaveTimer) {
    clearTimeout(scanSaveTimer);
    scanSaveTimer = null;
    if (current) store.saveScan(current);
  }
}

// ---------- Recycle Bin queue ----------
// Deletes wait a few seconds so Undo can cancel them; after that they go to the Recycle Bin.
const pendingTrash = new Map(); // path -> batch
let batchSeq = 0;

async function runTrash(paths) {
  if (!paths.length) return;
  const res = await trash({ items: paths }, allowedRoots(), () => {}, () => false);
  removeTrashed(res.trashed);
  send('trash:done', { trashed: res.trashed, failed: res.failed });
}

function queueTrash(paths, delay) {
  const batch = { id: ++batchSeq, paths: new Set(), timer: null };
  for (const p of paths) {
    if (pendingTrash.has(p)) continue;
    batch.paths.add(p);
    pendingTrash.set(p, batch);
  }
  batch.timer = setTimeout(() => {
    const list = [...batch.paths];
    list.forEach((p) => pendingTrash.delete(p));
    runTrash(list);
  }, delay);
}

function cancelTrash(paths) {
  const cancelled = [];
  for (const p of paths) {
    const b = pendingTrash.get(p);
    if (!b) continue;
    b.paths.delete(p);
    pendingTrash.delete(p);
    cancelled.push(p);
    if (!b.paths.size) clearTimeout(b.timer);
  }
  return cancelled;
}

async function flushTrash() {
  const list = [...pendingTrash.keys()];
  for (const b of new Set(pendingTrash.values())) clearTimeout(b.timer);
  pendingTrash.clear();
  await runTrash(list);
}

function registerIpc() {
  ipcMain.handle('state:load', () => ({ state: store.loadState(), scan: current, platform: process.platform }));
  ipcMain.handle('state:save', (_e, s) => store.saveState(s));
  ipcMain.handle('drives:list', () => listDrives());
  ipcMain.handle('checklist:get', () => checklist());

  ipcMain.handle('dialog:pickFolders', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('dialog:pickDest', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose backup destination', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('export:save', async (_e, { text, name }) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, '\uFEFF' + text, 'utf8'); // BOM so Excel reads UTF-8
    return r.filePath;
  });

  ipcMain.handle('scan:start', async (_e, opts) => {
    cancelFlag = false;
    const roots = dedupeRoots(opts.roots);
    const res = await scan(roots, opts, (p) => send('scan:progress', p), () => cancelFlag);
    send('scan:progress', { phase: 'dupes', done: 0, total: 0 });
    const dupGroups = cancelFlag ? {} : await findDuplicates(res.files, (p) => send('scan:progress', p), () => cancelFlag);
    current = { roots, scannedAt: Date.now(), minSize: opts.minSize, files: res.files, folders: res.folders, dupGroups, stats: res.stats, cancelled: cancelFlag };
    knownPaths = new Set(current.files.map((f) => f.path));
    send('scan:progress', { phase: 'saving' });
    store.saveScan(current);
    return current;
  });
  ipcMain.handle('scan:cancel', () => (cancelFlag = true));
  ipcMain.handle('exec:cancel', () => (cancelFlag = true));

  ipcMain.handle('dup:verify', (_e, paths) => verifyGroup(paths.filter((p) => knownPaths.has(p))));

  ipcMain.handle('file:thumb', async (_e, p) => {
    if (!knownPaths.has(p)) return null;
    try {
      if (process.platform === 'win32' || process.platform === 'darwin') {
        const img = await nativeImage.createThumbnailFromPath(p, { width: 480, height: 480 });
        if (!img.isEmpty()) return img.toDataURL();
      }
    } catch {
      /* no thumbnail handler for this type */
    }
    try {
      return (await app.getFileIcon(p, { size: 'large' })).toDataURL();
    } catch {
      return null;
    }
  });
  ipcMain.handle('file:peek', async (_e, p) => {
    if (!knownPaths.has(p)) return null;
    try {
      const fh = await fs.promises.open(p, 'r');
      const buf = Buffer.alloc(4000);
      const { bytesRead } = await fh.read(buf, 0, 4000, 0);
      await fh.close();
      const slice = buf.subarray(0, bytesRead);
      if (slice.includes(0)) return null; // binary
      return slice.toString('utf8');
    } catch {
      return null;
    }
  });
  ipcMain.handle('file:open', (_e, p) => shell.openPath(p));
  ipcMain.handle('file:reveal', (_e, p) => shell.showItemInFolder(p));

  ipcMain.handle('disk:free', async (_e, p) => {
    try {
      const s = await fs.promises.statfs(p);
      return s.bavail * s.bsize;
    } catch {
      return null;
    }
  });

  ipcMain.handle('exec:backup', async (_e, { plan, dest }) => {
    cancelFlag = false;
    return backup(plan, dest, (p) => send('exec:progress', { kind: 'backup', ...p }), () => cancelFlag);
  });
  ipcMain.handle('trash:queue', (_e, { paths, delay }) => queueTrash(paths, Math.max(0, Math.min(delay ?? 5000, 30000))));
  ipcMain.handle('trash:cancel', (_e, paths) => cancelTrash(paths));
  ipcMain.handle('recycle:open', () => {
    if (process.platform === 'win32') spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' }).unref();
    else shell.openPath(path.join(os.homedir(), '.local', 'share', 'Trash', 'files'));
  });
}

app.whenReady().then(() => {
  registerMediaProtocol();
  registerIpc();
  createWindow();
});

// Make sure queued deletes still happen when the app is closed during the undo window.
let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || (!pendingTrash.size && !scanSaveTimer)) return;
  e.preventDefault();
  quitting = true;
  flushTrash()
    .catch(() => {})
    .finally(() => {
      flushScanSave();
      app.quit();
    });
});

app.on('window-all-closed', () => app.quit());
