import { t } from "@zicode/studio-sdk";
import { editorFingerprint, missingNoteConflict, UnverifiedNoteSave } from "./editor-save";
import { isMissingNoteError, matchesNoteReference } from "./note-reference";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

export function createEditorConflict({ get, set, gateway, capture, waitForSave, retain, notify }: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  gateway: NotesGatewayLike;
  capture(): NotesOperationScope;
  waitForSave(): Promise<void>;
  retain(state: NotesState): Promise<void>;
  notify(message: string): void;
}) {
  return {
    async keepDraftAndOpenTrash() {
      const before = get();
      if (!before.selectedNote || !before.dirty || !isMissingNoteError(before.editorConflict) ||
          before.editorLocked || before.transferBusy || before.recoveryBusy || before.attachmentTarget) return;
      const scope = capture();
      const fingerprint = editorFingerprint(before);
      const current = () => scope.isCurrent() && get().mode === before.mode && get().dirty &&
        isMissingNoteError(get().editorConflict) && editorFingerprint(get()) === fingerprint;
      set({ editorLocked: true });
      before.cancelAutosave();
      try {
        await waitForSave();
        if (!current()) return;
        // The note may have been deleted elsewhere. Never recreate it implicitly.
        await retain(get());
        if (!current()) return;
        set({
          mode: "trash", selectedNote: null, selectedNotebookId: null, newNotebookParentId: null,
          draftTitle: "", draftIcon: "", draftContent: "", draftTags: [],
          dirty: false, saveDisabled: true, saveState: "idle", editorConflict: null, editorCopyPaused: false, error: null,
        });
        notify(t("Your edits are in Local note recovery. You can restore the original from the trash if it is listed."));
        void get().load({ preserveSelection: false });
      } catch {
        if (current()) set({
          error: new Error(t("Could not keep a local copy. Your edits are still in the editor. Retry or download your draft.")),
        });
      } finally {
        if (scope.isCurrent()) set({ editorLocked: false, saveDisabled: !get().dirty });
      }
    },
    async reloadConflictedNote() {
      const before = get();
      const note = before.selectedNote;
      if (!note || !before.dirty || !(before.editorConflict || before.editorCopyPaused) ||
          before.editorLocked || before.transferBusy || before.recoveryBusy) return;
      const scope = capture();
      const fingerprint = editorFingerprint(before);
      const current = () => scope.isCurrent() && editorFingerprint(get()) === fingerprint;
      set({ editorLocked: true });
      get().cancelAutosave();
      try {
        await waitForSave();
        if (!current() || !get().dirty || !(get().editorConflict || get().editorCopyPaused)) return;
        // Read first: failed reads keep the current editor and ordinary recovery draft.
        const response = await gateway.get(scope.sceneId, scope.workspaceId, note.notebookId, note.id);
        if (!current()) return;
        if (!matchesNoteReference(response.note, note)) throw new Error("Unexpected note identity");
        await retain(get());
        if (!current()) return;
        set({
          selectedNote: response.note, selectedNotebookId: response.note.notebookId,
          draftTitle: response.note.title, draftIcon: response.note.icon ?? "",
          draftContent: response.note.content, draftTags: [...response.note.tags],
          dirty: false, saveDisabled: true, saveState: "idle", editorConflict: null, editorCopyPaused: false,
          ...(before.editorCopyPaused ? { error: null } : {}),
        });
        if (response.note.notebookId !== note.notebookId) {
          get().toggleNotebookExpanded(response.note.notebookId, true);
          void get().load();
        }
        void get().loadBacklinks(response.note);
        notify(t("Saved version loaded. Your edits are kept in Local note recovery."));
      } catch (error) {
        if (!current()) return;
        const Failure = before.editorConflict instanceof UnverifiedNoteSave ? UnverifiedNoteSave : Error;
        set({
          editorConflict: missingNoteConflict(error) ??
            new Failure(t("Could not reload this note safely. Your edits are still in the editor. Retry or download your draft.")),
        });
      } finally {
        if (scope.isCurrent()) set({ editorLocked: false, saveDisabled: !get().dirty });
      }
    },
  };
}
