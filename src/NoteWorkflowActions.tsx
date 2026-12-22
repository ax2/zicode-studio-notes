import { t } from "@zicode/studio-sdk";
import type { NotesStore } from "./notesStore";

export function NoteWorkflowActions({ store }: { store: NotesStore }) {
  const busy = store((state) => state.workflowBusy);
  const disabled = store((state) =>
    Boolean(state.workflowBusy || state.editorLocked || state.transferBusy),
  );
  const needsRepair = store(state => Boolean(state.selectedNotebookId &&
    state.snapshot.repairNotebookIds?.includes(state.selectedNotebookId)));
  if (!needsRepair) return null;
  return (
    <section className="ui-card" aria-label={t("Repair note index")}>
      <p>{t("This notebook has an index or file problem. Rescan Markdown files to rebuild its index and report damaged files and unlinked attachments.")}</p>
      <button type="button" className="notes-nav-button" disabled={disabled} onClick={() => void store.getState().rebuildIndex()}>
        {t("Repair note index")}
      </button>
      {busy === "rebuild" && <p role="status">{t("Checking the notebook…")}</p>}
    </section>
  );
}
