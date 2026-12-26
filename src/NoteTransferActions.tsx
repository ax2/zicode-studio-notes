import { useState } from "react";
import { t } from "@zicode/studio-sdk";
import { canExportNote } from "./note-transfer";
import type { NotesStore } from "./notesStore";
export { NotesImportPreview } from "./NotesImportPreview";

export function NoteTransferActions({ store }: { store: NotesStore }) {
  const busy = store((state) => state.transferBusy);
  const restoreError = store(state => state.restoreError);
  const book = store(state => state.snapshot.notebooks.find(row => row.id === state.selectedNotebookId));
  const canExport = store(canExportNote);
  const locked = store(state => state.editorLocked || !!state.externalImport);
  const [all, setAll] = useState(true);
  const action = (label: string, run: () => Promise<void>, disabled = false) => (
    <button type="button" className="notes-nav-button" disabled={busy || locked || disabled} onClick={() => void run()}>
      {label}
    </button>
  );
  const state = store.getState();
  if (state.isolated) return <div aria-busy={busy}>
    {action(t("Import Markdown into this notebook"), state.importMarkdown, !book)}
    {state.canImportFolder && action(t("Import Markdown folder"), state.selectFolderImport)}
    {state.canImportFile && <>
      {action(t("Import text or HTML"), () => state.selectExternalImport("document"))}
      {action(t("Import Joplin library (.jex)"), state.selectExternalImport)}
      {action(t("Import Evernote notes (.enex)"), () => state.selectExternalImport("evernote"))}
    </>}
    {action(t("Export note as Markdown"), state.downloadNote, !canExport)}
    {busy && <p role="status">{t("Notes import or export in progress…")}</p>}
  </div>;
  return (
    <div aria-busy={busy}>
      <details>
        <summary>{t("Import notes")}</summary>
        {action(t("Import notes from a file"), state.selectExternalImport)}
        {action(t("Import Markdown folder"), state.selectFolderImport)}
      </details>
      {action(t("Export note as Markdown"), state.downloadNote, !canExport)}
      <details>
        <summary>{t("Backup and restore")}</summary>
        <label>{t("Backup scope")}{" "}
          <select className="ui-input" value={all || !book ? "all" : "current"} disabled={busy || locked}
            onChange={event => setAll(event.target.value === "all")}>
            <option value="all">{t("All notebooks")}</option>
            {book && <option value="current">{book.title}</option>}
          </select>
        </label>
        {action(t("Save backup"), all || !book ? state.exportAllBackup : state.exportBackup)}
        {action(t("Restore notes from backup"), state.importBackup)}
        {restoreError && <p className="notes-form-error" role="alert">{restoreError.message}</p>}
      </details>
      {busy ? <p role="status">{t("Notes import or export in progress…")}</p> : null}
    </div>
  );
}
