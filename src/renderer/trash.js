// Delete = move to the Recycle Bin after a short undo window.
import { S, decideFiles, decideFolder, undo, isUnder, folderEffective, basename, fmtBytes, plural, esc } from './state.js';
import { toast, confirmModal } from './ui.js';

export const UNDO_MS = 5000;

/** Files: marked right away (they leave the deck) and trashed after UNDO_MS. */
export function trashFiles(paths, label) {
  if (!paths.length) return;
  const step = decideFiles(paths, 'delete', label);
  step.trash = [...paths];
  window.api.queueTrash(paths, UNDO_MS);
  return step;
}

/** Whole folder, after a confirmation. Refuses folders that hold something marked Keep. */
export async function trashFolder(folder) {
  const kept =
    Object.entries(S.decisions).filter(([p, v]) => v === 'keep' && isUnder(p, folder)).length +
    Object.entries(S.folderDecisions).filter(([p, v]) => v === 'keep' && isUnder(p, folder)).length +
    (folderEffective(folder).d === 'keep' ? 1 : 0);
  const node = S.scan.folders[folder];
  if (kept) {
    await confirmModal({
      title: 'This folder has things you want to keep',
      bodyHtml: `<p><b>${esc(folder)}</b> contains ${plural(kept, 'item')} marked Keep, so it can't go to the Recycle Bin as a whole. Delete the files inside one by one instead.</p>`,
      okText: 'OK',
      cancelText: '',
    });
    return null;
  }
  const important = S.scan.files.filter((f) => isUnder(f.path, folder) && (f.tags.includes('critical') || f.tags.includes('personal')));
  const ok = await confirmModal({
    title: `Move “${basename(folder)}” to the Recycle Bin?`,
    bodyHtml: `<p class="mono">${esc(folder)}</p>
      <p>${node ? `${fmtBytes(node.size)} · ${plural(node.count, 'file')}` : ''}</p>
      ${important.length ? `<div class="warnbox">⚠️ ${plural(important.length, 'file')} inside look personal or important:<div class="errlist mono">${important.slice(0, 30).map((f) => esc(f.name)).join('<br>')}</div></div>` : ''}`,
    okText: 'Move to Recycle Bin',
    danger: true,
  });
  if (!ok) return null;
  const step = decideFolder(folder, 'delete', `🗑 Folder · ${basename(folder)}`);
  step.trash = [folder];
  window.api.queueTrash([folder], UNDO_MS);
  toast(`Moving “${basename(folder)}” to the Recycle Bin`, { label: 'Undo', fn: () => undoLast() });
  return step;
}

/** Undo the last step. Deletes still in their undo window are cancelled; finished ones can't be undone here. */
export async function undoLast() {
  const step = S.undo[S.undo.length - 1];
  if (!step) return null;
  if (step.trash) {
    const cancelled = await window.api.cancelTrash(step.trash);
    if (!cancelled.length) {
      S.undo.pop();
      toast('Already in the Recycle Bin. Restore it from there.', { label: 'Open Recycle Bin', fn: () => window.api.openRecycleBin() });
      return null;
    }
    step.changes = step.changes.filter((c) => cancelled.includes(c.path));
  }
  const done = undo();
  if (done) toast('Undone: ' + done.label);
  return done;
}
