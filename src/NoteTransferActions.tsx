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
  return (
    <div aria-busy={busy}>
      <details>
        <summary>{t("Import notes")}</summary>
        {action(t("Import notes from a file"), state.selectExternalImport, !state.canImportFile)}
        {state.canImportFile && <p className="notes-import-formats">
          {state.isolated ? "TXT · HTML · JEX · ENEX · Markdown" : "TXT · HTML · JEX · ENEX · Markdown · .zicode-notes"}
        </p>}
        {state.isolated && action(t("Import Markdown into this notebook"), state.canImportFile ? () => state.selectExternalImport("markdown") : state.importMarkdown, !book)}
        {action(t("Import Markdown folder"), state.selectFolderImport, !state.canImportFolder)}
        {(!state.canImportFile || !state.canImportFolder) && <p className="notes-nav-message">{t("This host does not support all import formats.")}</p>}
      </details>
      {action(t("Export note as Markdown"), state.downloadNote, !canExport)}
      <details>
        <summary>{t("Backup and restore")}</summary>
        {state.isolated ? <p className="notes-nav-message">{t("Full backup and restore require Studio Desktop. You can still export Markdown.")}</p> : <>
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
        </>}
      </details>
      {busy ? <p role="status">{t("Notes import or export in progress…")}</p> : null}
    </div>
  );
}
