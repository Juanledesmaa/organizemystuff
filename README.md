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

1. **Scan**: pick drives or folders. Files ≥ the size threshold (1 MB by default) are listed, biggest first. Rescan any time, either keeping your decisions or starting fresh.
2. **Swipe**: `←` Recycle Bin · `→` keep · `↓` later · `Z` undo. You can also drag the card. Swiping left moves the file to the Recycle Bin after 5 seconds, so Undo works within that time.
3. **Browse**: a filterable, sortable table with bulk actions.
4. **Folders**: shows where the space goes, lets you keep a whole folder or send it to the Recycle Bin, and has a "Don't forget" checklist.
5. **Back up**: copies everything you kept to another drive (same folder structure, can be resumed) and exports a CSV.

Deletes always go to the Recycle Bin. Nothing is permanently deleted. Decisions are saved automatically.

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
