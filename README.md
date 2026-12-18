# Organize My Stuff

Tinder-style desktop app (Electron) to decide which files to keep before formatting Windows. It goes from your heaviest file to the smallest.

## Run

```bash
npm install
npm start
```

Build a portable `.exe` (run this on Windows):

```bash
npm run dist
```

## How it works

1. **Scan**: pick drives or folders. Files ≥ the size threshold (1 MB by default) are listed, biggest first. Windows/Program Files are skipped unless you include them.
2. **Swipe**: `→` keep · `←` delete · `↓` skip · `Z` undo · `Shift+←/→` decide the whole folder. You can also drag the card. Filter the deck by type, insight or folder.
3. **Browse**: a filterable, sortable table with bulk actions ("Keep all", "Accept suggestions", …).
4. **Folders**: shows where the space goes, lets you keep or delete whole folders, and has a "Don't forget" checklist (browser profiles, SSH keys, game saves, WSL, …).
5. **Review**: copy everything you kept to a backup drive (same folder structure, can be resumed), move deleted items to the Recycle Bin, and export a CSV of every decision.

Nothing on disk changes until you confirm in Review, and deleted items go to the Recycle Bin. Decisions are saved automatically and survive a rescan.

## Insights

| Tag | Meaning |
| --- | --- |
| Duplicate | Same size and same sampled content as another file ("Verify identical" compares the full files) |
| Safe to delete | Temp files, caches, crash dumps, logs |
| Re-downloadable | Installers, ISOs, game libraries, `node_modules`, package caches |
| Personal | Photos, videos, music and documents, mostly in your user folders |
| Critical | SSH keys, certificates, password databases, wallets (always listed, even when tiny) |
| Old / Huge | Not modified in 3+ years / larger than 4 GB |

Suggestions are simple path and file-type rules, so treat them as hints.
