import { useState } from "react";
import { t } from "@zicode/studio-sdk";
import type { ExternalNotesPreview, NotesStore } from "./notesStore";

export function NoteTransferActions({ store }: { store: NotesStore }) {
  const busy = store((state) => state.transferBusy);
  const restoreError = store(state => state.restoreError);
  const book = store(state => state.snapshot.notebooks.find(row => row.id === state.selectedNotebookId));
  const note = store(state => state.selectedNote);
  const [all, setAll] = useState(true);
  const action = (label: string, run: () => Promise<void>, disabled = false) => (
    <button type="button" className="notes-nav-button" disabled={busy || disabled} onClick={() => void run()}>
      {label}
    </button>
  );
  const state = store.getState();
  if (state.isolated) return <div aria-busy={busy}>
    {action(t("Import Markdown into this notebook"), state.importMarkdown, !book)}
    {action(t("Export note as Markdown"), state.downloadNote, !note)}
  </div>;
  return (
    <div aria-busy={busy}>
      <details>
        <summary>{t("Import notes")}</summary>
        {action(t("Import notes from a file"), state.selectExternalImport)}
        {action(t("Import Markdown folder"), state.selectFolderImport)}
      </details>
      {action(t("Export note as Markdown"), state.downloadNote, !note)}
      <details>
        <summary>{t("Backup and restore")}</summary>
        <label>{t("Backup scope")}{" "}
          <select className="ui-input" value={all || !book ? "all" : "current"} disabled={busy}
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

export function NotesImportPreview({ store }: { store: NotesStore }) {
  const external = store((state) => state.externalImport);
  const busy = store((state) => state.transferBusy);
  const error = store((state) => state.error);
  const [destination, setDestination] = useState<{ report: ExternalNotesPreview; notebookId: string }>();
  if (!external) return null;
  const targetNotebookId = destination?.report === external.report ? destination.notebookId : "";
  const conflictCount = external.report.preview.reduce((count, book) => count + (book.conflicts?.length ?? 0), 0);
  return (
    <section className="notes-state-panel ui-card" aria-label={t("Notes import preview")} aria-busy={busy}>
      <h1>{t("Notes import preview")}</h1>
      <p>{external.name}</p>
      {Boolean(external.report.targetNotebooks?.length) && (
        <label>
          {t("Import into notebook")}{" "}
          <select
            className="ui-input"
            disabled={busy}
            value={targetNotebookId}
            onChange={(event) => setDestination({ report: external.report, notebookId: event.target.value })}
          >
            <option value="">{t("Create a new notebook")}</option>
            {external.report.targetNotebooks?.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
          </select>
        </label>
      )}
      <p>{t(targetNotebookId ? "A new note will be added to the selected notebook." : "Import creates new copies. Existing notebooks keep their content.")}</p>
      {!targetNotebookId && <ul>
        {external.report.preview.map((book) => (
          <li key={book.id}>
            <strong>{book.title}</strong>
            {book.parentId && <span>{" · "}{external.report.preview.find((parent) => parent.id === book.parentId)?.title}</span>}
            {" · "}{t("Notes")} {book.noteCount}
            {" · "}{t("Attachments")} {book.attachmentCount}
            {book.titleExists && <span>{" · "}{t("Same title exists")}</span>}
            {!!book.conflicts?.length && (
              <details open={conflictCount <= 8}>
                <summary>{t("Conflicting notes")} ({book.conflicts.length})</summary>
                <ul>
                  {book.conflicts.map((note, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: This immutable preview has no per-row controls and can contain identical conflict messages.
                    <li key={index}>
                      <strong>{note.title}</strong>
                      {note.sameTitle && <>{" · "}{t("Same note title in this notebook")}</>}
                      {note.sameContent && <>{" · "}{t("Same content and linked attachments")}</>}
                      <span>{" · "}{note.existingNotebook} / {note.existingTitle}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>}
      {external.report.warnings.length > 0 && (
        <details>
          <summary>{t("Items requiring review")} ({external.report.warnings.length})</summary>
          <ul>
            {external.report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </details>
      )}
      {external.report.duplicateReviewIncomplete && (
        <p role="status">{t("The duplicate scan is incomplete. You can still import copies.")}</p>
      )}
      {!targetNotebookId && conflictCount > 0 && !external.report.duplicateReviewIncomplete && (
        <button type="button" disabled={busy} onClick={() => void store.getState().commitExternalImport(undefined, "skip")}>
          {t("Skip conflicting notes")}
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => void store.getState().commitExternalImport(targetNotebookId || undefined)}>
        {t(!targetNotebookId && (conflictCount > 0 || external.report.duplicateReviewIncomplete) ? "Import new copies" : "Import the selected notes")}
      </button>
      <button type="button" disabled={busy} onClick={() => store.getState().cancelExternalImport()}>
        {t("Cancel")}
      </button>
      {error && <p role="alert">{error.message}</p>}
    </section>
  );
}
