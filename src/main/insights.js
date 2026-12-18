// Rule-based insights: category, tags and a keep/let-go suggestion per file.
// Paths are matched lowercased with forward slashes so rules work on Windows and elsewhere.

const CATEGORY_BY_EXT = {};
const addCat = (cat, exts) => exts.split(' ').forEach((e) => (CATEGORY_BY_EXT[e] = cat));
addCat('video', 'mp4 mkv avi mov wmv flv webm m4v mpg mpeg ts m2ts 3gp vob');
addCat('image', 'jpg jpeg png gif bmp tif tiff webp heic heif raw cr2 cr3 nef arw dng orf rw2 psd xcf svg ico');
addCat('audio', 'mp3 wav flac aac ogg m4a wma opus aiff alac mid midi');
addCat('document', 'pdf doc docx xls xlsx xlsm ppt pptx odt ods odp txt rtf md csv epub mobi azw3 pages key numbers one');
addCat('archive', 'zip rar 7z tar gz bz2 xz tgz zst cab');
addCat('installer', 'exe msi msix msixbundle appx appxbundle iso img dmg vhd vhdx vmdk apk');
addCat('code', 'js ts jsx tsx py java kt c h cpp hpp cs swift go rs rb php html css scss json xml yml yaml sql sh ps1 bat ipynb');
addCat('data', 'db sqlite sqlite3 mdb accdb pst ost bak sav');
addCat('system', 'tmp temp log dmp mdmp etl chk old cache dll sys pdb lnk');

const CRITICAL_EXT = new Set(['kdbx', 'kdb', 'pem', 'key', 'ppk', 'pfx', 'p12', 'ovpn', 'gpg', 'asc', 'wallet', 'keystore', 'jks']);
const CRITICAL_NAMES = new Set(['wallet.dat', 'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa', '.env', 'credentials', 'known_hosts']);

const SAFE_EXT = new Set(['tmp', 'temp', 'dmp', 'mdmp', 'etl', 'chk', 'log']);
const SAFE_SEGMENTS = [
  ['/temp/', 'Temporary files folder'],
  ['/tmp/', 'Temporary files folder'],
  ['/cache/', 'App cache, rebuilt automatically'],
  ['/caches/', 'App cache, rebuilt automatically'],
  ['/code cache/', 'Browser/app code cache'],
  ['/gpucache/', 'GPU shader cache'],
  ['/shadercache/', 'Shader cache'],
  ['/dxcache/', 'DirectX shader cache'],
  ['/d3dscache/', 'DirectX shader cache'],
  ['/inetcache/', 'Internet Explorer/Edge cache'],
  ['/webcache/', 'Web cache'],
  ['/crashdumps/', 'Crash dump'],
  ['/crashpad/', 'Crash report data'],
  ['/minidump/', 'Crash dump'],
  ['/__pycache__/', 'Python bytecode cache'],
  ['/.cache/', 'Cache folder'],
  ['/npm-cache/', 'npm download cache'],
  ['/pip/cache/', 'pip download cache'],
  ['/deriveddata/', 'Build output (Xcode DerivedData)'],
  ['/softwaredistribution/download/', 'Windows Update downloads'],
  ['/$recycle.bin/', 'Recycle Bin'],
];

const REINSTALL_SEGMENTS = [
  ['/node_modules/', 'npm packages, reinstall with npm install'],
  ['/steamapps/common/', 'Steam game, re-downloadable'],
  ['/steamlibrary/', 'Steam library, re-downloadable'],
  ['/epic games/', 'Epic game, re-downloadable'],
  ['/riot games/', 'Riot game, re-downloadable'],
  ['/xboxgames/', 'Xbox game, re-downloadable'],
  ['/gog games/', 'GOG game, re-downloadable'],
  ['/ea games/', 'EA game, re-downloadable'],
  ['/battle.net/', 'Battle.net game, re-downloadable'],
  ['/.nuget/packages/', 'NuGet package cache'],
  ['/.m2/repository/', 'Maven package cache'],
  ['/.gradle/', 'Gradle cache'],
  ['/go/pkg/mod/', 'Go module cache'],
  ['/.cargo/registry/', 'Cargo package cache'],
  ['/.rustup/', 'Rust toolchain, reinstallable'],
  ['/site-packages/', 'Python packages, reinstallable'],
  ['/.venv/', 'Python virtual env, reinstallable'],
  ['/venv/', 'Python virtual env, reinstallable'],
  ['/android/sdk/', 'Android SDK, reinstallable'],
  ['/program files/', 'Installed program, reinstallable'],
  ['/program files (x86)/', 'Installed program, reinstallable'],
];

const PERSONAL_SEGMENTS = ['/desktop/', '/documents/', '/pictures/', '/videos/', '/music/', '/onedrive', '/dropbox/', '/google drive/', '/icloud', '/dcim/', '/camera roll/', '/screenshots/', '/saved games/'];

const OLD_MS = 3 * 365 * 24 * 3600 * 1000;
const HUGE = 4 * 1024 ** 3;

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

function isCritical(name) {
  const lower = name.toLowerCase();
  return CRITICAL_NAMES.has(lower) || CRITICAL_EXT.has(extOf(lower));
}

function normalize(p) {
  return p.toLowerCase().replace(/\\/g, '/');
}

/** Returns { category, tags: string[], suggestion: 'keep'|'delete'|'review', reason } */
function analyze(file, now = Date.now()) {
  const p = normalize(file.path);
  const ext = extOf(file.name);
  const category = CATEGORY_BY_EXT[ext] || 'other';
  const tags = [];
  let suggestion = 'review';
  let reason = 'No strong signal, take a look.';

  if (now - file.mtime > OLD_MS) tags.push('old');
  if (file.size >= HUGE) tags.push('huge');

  const inPersonal = PERSONAL_SEGMENTS.some((s) => p.includes(s));

  if (CRITICAL_EXT.has(ext) || CRITICAL_NAMES.has(file.name.toLowerCase()) || p.includes('/.ssh/')) {
    tags.push('critical');
    return { category, tags, suggestion: 'keep', reason: 'Looks like a key, credential or password database. Keep it.' };
  }

  const safeSeg = SAFE_SEGMENTS.find(([s]) => p.includes(s));
  if (SAFE_EXT.has(ext) || safeSeg) {
    tags.push('safe');
    suggestion = 'delete';
    reason = safeSeg ? safeSeg[1] + '.' : `.${ext} files are temporary or diagnostic.`;
  }

  const reSeg = REINSTALL_SEGMENTS.find(([s]) => p.includes(s));
  const isDownloadedInstaller = category === 'installer' && (p.includes('/downloads/') || ['msi', 'iso', 'img', 'msix', 'appx'].includes(ext));
  if (reSeg || isDownloadedInstaller) {
    tags.push('reinstallable');
    if (suggestion === 'review') {
      suggestion = 'delete';
      reason = reSeg ? reSeg[1] + '.' : 'Installer or disk image, usually re-downloadable.';
    }
  }

  if (p.includes('/windows.old/') && !p.includes('/windows.old/users/')) {
    if (!tags.includes('safe')) tags.push('safe');
    suggestion = 'delete';
    reason = 'Leftover system files from a previous Windows install.';
  }

  if (suggestion === 'review' && ['image', 'video', 'audio', 'document'].includes(category)) {
    tags.push('personal');
    suggestion = 'keep';
    reason = inPersonal ? `Personal ${category} in your user folders.` : `Looks like a personal ${category}.`;
  } else if (suggestion === 'review' && inPersonal) {
    tags.push('personal');
    reason = 'Lives in one of your personal folders.';
  }

  return { category, tags, suggestion, reason };
}

module.exports = { analyze, extOf, isCritical, normalize, PERSONAL_SEGMENTS };
