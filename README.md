# Organize My Stuff

Tinder-style desktop app (Electron) to decide which files to keep before formatting Windows. It goes from your heaviest file to the smallest.

## Get it (no install)

1. Open the repo's **Releases** page and download `OrganizeMyStuff-x.y.z-portable.exe` from the latest release.
2. Double-click it. No installer, no admin rights.
3. If Windows shows *"Windows protected your PC"*, click **More info → Run anyway** (the app isn't code-signed).

Tip: put the `.exe` on a USB stick or external drive. Your decisions are saved next to it in `OrganizeMyStuff-data`, so they survive the format.

Every push to `main` builds a new release automatically (`.github/workflows/release.yml`).

## Run from source

```bash
npm install
npm start      # run the app
npm run dist   # build dist/OrganizeMyStuff-x.y.z-portable.exe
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
