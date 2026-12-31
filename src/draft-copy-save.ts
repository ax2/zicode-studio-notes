import { t } from "@zicode/studio-sdk";
import type { NoteDraft } from "./draft-repository";
import { noteFieldIssue } from "./note-text";
import { matchesWrittenNote } from "./note-reference";
import { editorFingerprint } from "./editor-save";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

export function editorMatchesDraft(state: NotesState, draft: NoteDraft) {
  return state.selectedNote?.id === draft.note.id &&
    state.selectedNote.notebookId === draft.note.notebookId &&
    state.draftTitle === draft.title &&
    state.draftIcon === draft.icon &&
    state.draftContent === draft.content &&
    JSON.stringify(state.draftTags) === JSON.stringify(draft.tags);
}

export function createDraftCopySaver({ get, set, capture, gateway, prepare, forget, retireEditor, notify }: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  capture(): NotesOperationScope;
  gateway: NotesGatewayLike;
  prepare(draft: NoteDraft, notebookId: string): Promise<NoteDraft | null>;
  forget(draft: NoteDraft): Promise<void>;
  retireEditor(state: NotesState): Promise<void>;
  notify(message: string): void;
}) {
  return async function saveCopy(draft: NoteDraft, destination?: string) {
    if (get().editorLocked || get().transferBusy || draft.saveAttemptNotebookId) return;
    if (noteFieldIssue(draft.title, draft.icon, draft.content)) return;
    const scope = capture();
    const notebookId = destination ?? (get().snapshot.notebooks.some((book) => book.id === draft.note.notebookId)
      ? draft.note.notebookId
      : (get().selectedNotebookId ?? get().snapshot.notebooks[0]?.id));
    if (!notebookId || !get().snapshot.notebooks.some((book) => book.id === notebookId)) {
      set({ error: new Error(t("Create a notebook before saving a recovery copy.")) });
      return;
    }
    const before = get();
    const matches = editorMatchesDraft(before, draft);
    const fingerprint = editorFingerprint(before);
    // A request to create a copy must never fall back to saving over the
    // original. Keep unrelated editors on their normal autosave schedule.
    set({ editorLocked: true, recoveryBusy: true, error: null,
      ...(before.dirty && matches ? { editorCopyPaused: true } : {}),
    });
    get().cancelAutosave();
    let attempted = false;
    try {
      const retained = await prepare(draft, notebookId);
      if (!retained || !scope.isCurrent()) return;
      attempted = true;
      const response = await gateway.create(scope.sceneId, scope.workspaceId, notebookId, {
        title: draft.title.trim() || t("Untitled note"),
        icon: draft.icon,
        content: draft.content,
        tags: [...draft.tags],
      });
      if (!scope.isCurrent()) return;
      if (!matchesWrittenNote(response?.note, notebookId, draft.content) || response.note.id === draft.note.id)
        throw new Error("Unverified recovery copy");
      if (!get().syncLeaveGuard.current && (!before.dirty || matches) && fingerprint === editorFingerprint(get())) {
        if (matches) {
          await retireEditor(before);
          if (!scope.isCurrent()) return;
        }
        set({
          selectedNote: response.note,
          selectedNotebookId: notebookId,
          mode: "library",
          preview: false,
          dirty: false,
          editorCopyPaused: false,
          saveDisabled: true,
          saveState: "saved",
          selectedTag: null,
          sourceOnly: false,
          query: "",
        });
        get().syncDraftFromNote();
      }
      await forget(retained);
      if (!scope.isCurrent()) return;
      await get().load();
      if (scope.isCurrent()) notify(t("Recovery copy saved as a new note."));
    } catch {
      // The active editor has a persistent warning with a reload action.
      if (scope.isCurrent() && !(attempted && before.dirty && matches))
        set({
          error: new Error(
            t(attempted ? "The save result is uncertain. Check the destination notebook before retrying." : "Could not recover this note. Keep the draft, retry, or download it."),
          ),
        });
    } finally {
      if (scope.isCurrent()) {
        set({ editorLocked: false, recoveryBusy: false });
        if (get().dirty && !get().editorCopyPaused) get().scheduleAutosave();
      }
    }
  };
}
