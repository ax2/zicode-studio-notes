import { t } from "@zicode/studio-sdk";
import { isMissingNoteError, matchesWrittenNote } from "./note-reference";
import { noteFieldIssue } from "./note-text";
import { conversationNoteTitle, DEFAULT_NOTE_ICON } from "./notesLogic";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

export class UnverifiedNoteSave extends Error {}

export function autosavePaused(state: NotesState) {
  return state.editorCopyPaused || isMissingNoteError(state.editorConflict) ||
    state.editorConflict instanceof UnverifiedNoteSave;
}

export function missingNoteConflict(error: unknown) {
  if (!isMissingNoteError(error)) return null;
  const message = error.code === "note_not_found"
    ? t("This note could not be found. Check the trash or open the note from its current notebook.")
    : t("This notebook could not be found. Check the trash or refresh your notebooks.");
  return Object.assign(new Error(message), { code: error.code });
}

export function editorFingerprint(state: NotesState): string {
  return JSON.stringify([
    state.selectedNote?.notebookId,
    state.selectedNote?.id,
    state.draftTitle,
    state.draftIcon,
    state.draftContent,
    state.draftTags,
  ]);
}

export function createNoteEditorSave({
  get,
  set,
  gateway,
  capture,
  notify,
  localize,
}: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  gateway: NotesGatewayLike;
  capture(): NotesOperationScope;
  notify(message: string): void;
  localize(error: unknown): Error;
}) {
  // Writes to the same workspace stay ordered, even if the user leaves and returns.
  const pending = new Map<string, Promise<void>>();
  const scopeKey = (scope: NotesOperationScope) => JSON.stringify([scope.sceneId, scope.workspaceId]);
  async function perform(silent: boolean, scope: NotesOperationScope) {
    if (!scope.isCurrent()) return;
    const draft = get();
    const note = draft.selectedNote;
    if (!note || !draft.dirty || draft.pendingTag?.invalid) return;
    draft.cancelAutosave();
    const fieldIssue = noteFieldIssue(draft.draftTitle, draft.draftIcon, draft.draftContent);
    if (fieldIssue) {
      set({ saveDisabled: true, saveState: "failed", error: fieldIssue });
      return;
    }
    const fingerprint = editorFingerprint(draft);
    const title =
      draft.draftTitle.trim() && draft.draftTitle.trim() !== t("Untitled note")
        ? draft.draftTitle.trim()
        : draft.draftContent.trim()
          ? conversationNoteTitle(draft.draftContent)
          : t("Untitled note");
    const sameEditor = () =>
      scope.isCurrent() &&
      get().selectedNote?.id === note.id &&
      get().selectedNote?.notebookId === note.notebookId;
    set({ saveDisabled: true, saveState: "saving", ...(draft.saveState === "failed" ? { error: null } : {}) });
    try {
      const response = await gateway.save(scope.sceneId, scope.workspaceId, {
        ...note,
        title,
        content: draft.draftContent,
        icon: draft.draftIcon.trim() || DEFAULT_NOTE_ICON,
        tags: [...draft.draftTags],
      });
      if (!sameEditor()) return;
      if (!matchesWrittenNote(response?.note, note.notebookId, draft.draftContent) || response.note.id !== note.id) {
        set({
          editorConflict: new UnverifiedNoteSave(t("Could not verify the saved note. Autosave is paused. Reload the saved version to keep your edits in Local note recovery.")),
          dirty: true, saveState: "failed", error: null,
        });
        return;
      }
      // A save started before "Save as new note" cannot confirm that copy
      // or resume automatic writes on its behalf, even for identical text.
      const copyStarted = !draft.editorCopyPaused && get().editorCopyPaused;
      const changed = copyStarted || editorFingerprint(get()) !== fingerprint;
      set({
        selectedNote: response.note,
        ...(changed ? {} : { draftTitle: title }),
        dirty: changed,
        editorCopyPaused: changed && get().editorCopyPaused,
        saveState: changed ? "dirty" : "saved",
        editorConflict: null,
      });
      if (changed) get().scheduleAutosave();
      if (!silent && !changed) notify(t("Note saved"));
      setTimeout(() => {
        if (sameEditor() && !get().dirty && get().saveState === "saved") set({ saveState: "idle" });
      }, 2000);
      // Serialize writes only. A slow library refresh must not block opening another note.
      void get().load();
      if (sameEditor() && !get().dirty) void get().loadBacklinks(response.note);
    } catch (error) {
      if (sameEditor()) {
        const failure = missingNoteConflict(error) ?? localize(error);
        const conflict = (failure as Error & { code?: string }).code === "version_conflict" || isMissingNoteError(failure);
        set({
          ...(conflict ? { editorConflict: failure, error: null } : { error: failure }),
          dirty: true,
          saveState: "failed",
        });
      }
    } finally {
      if (sameEditor()) set({ saveDisabled: !get().dirty });
    }
  }
  async function waitForPending() {
    const scope = capture();
    const key = scopeKey(scope);
    while (scope.isCurrent() && pending.has(key)) await pending.get(key);
  }
  async function saveEditor(silent = false) {
    const scope = capture();
    const key = scopeKey(scope);
    // Wait for writes to this workspace, not unrelated workspaces.
    while (scope.isCurrent() && pending.has(key)) await pending.get(key);
    if (!scope.isCurrent() || get().editorLocked ||
        (silent && autosavePaused(get()))) return;
    const operation = perform(silent, scope);
    pending.set(key, operation);
    try {
      await operation;
    } finally {
      if (pending.get(key) === operation) pending.delete(key);
    }
  }
  return { saveEditor, waitForPending };
}
