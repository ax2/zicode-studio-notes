import { t } from "@zicode/studio-sdk";
import type { EditorTransitionGuard } from "./editor-transition";
import { DEFAULT_NOTE_ICON, type Note } from "./notesLogic";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";
import { matchesWrittenNote } from "./note-reference";
import { revealNotebook } from "./notebook-tree";

export type NewNoteCaret = { field: "title" | "content"; start: number; end: number };
type Input = { title: string; content: string; composing: boolean; caret?: NewNoteCaret };

export type PendingNote = Input & {
  id: symbol;
  canRetain: boolean;
  failure?: string;
  retaining?: boolean;
  edit(patch: Partial<Input>): void;
  requestSave(): void;
  goBack(): Promise<void>;
};

export function restoreNewNoteFocus(
  focus: true | NewNoteCaret, title: HTMLInputElement, body: HTMLTextAreaElement | null,
) {
  if (focus === true) {
    title.focus();
    title.select();
    return;
  }
  const field = focus.field === "title" ? title : body;
  field?.focus();
  field?.setSelectionRange(focus.start, focus.end);
}

export function createNewNoteAction({ get, set, capture, guard, gateway, localize, retain }: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  capture(): NotesOperationScope;
  guard: EditorTransitionGuard;
  gateway: NotesGatewayLike;
  localize(error: unknown): Error;
  retain(): Promise<boolean>;
}) {
  let untouched: Note | undefined;
  return async function newNote(destination?: string) {
    // The pending editor replaces the settings form before the create request.
    if (get().syncLeaveGuard.current && !(await get().canDeactivate())) return;
    const previous = get();
    if (previous.pendingNote || previous.pendingTag?.invalid || previous.editorLocked ||
        previous.transferBusy || previous.externalImport) return;
    // Only coalesce repeated shortcuts in the same, still untouched editor.
    if (!destination && untouched && previous.selectedNote === untouched && !previous.dirty &&
        previous.mode === "library" && !previous.preview && previous.selectedNotebookId === untouched.notebookId) {
      set({ focusTitleOnNextRender: true });
      return;
    }
    untouched = undefined;
    const notebookId = destination ?? previous.selectedNotebookId ?? previous.snapshot.notebooks[0]?.id;
    if (!notebookId) {
      if ((await guard.prepare())?.unchanged()) set({ mode: "new-notebook" });
      return;
    }
    const scope = capture();
    const id = Symbol();
    const active = () => scope.isCurrent() && get().pendingNote?.id === id;
    let ready: (() => Promise<void>) | undefined;
    let saveRequested = false;

    // Until create returns a real identity, none of these edits belong to the old editor.
    set({ pendingNote: {
      id, canRetain: !!scope.workspaceId, title: "", content: "", composing: false,
      edit(patch) {
        if (!active() || get().pendingNote?.retaining) return;
        set({ pendingNote: { ...get().pendingNote!, ...patch } });
        if (patch.composing === false) void ready?.();
      },
      requestSave() { saveRequested = true; },
      async goBack() {
        const current = get().pendingNote;
        if (!active() || !current?.failure || current.retaining || current.composing) return;
        if (current.title || current.content) {
          if (!current.canRetain) return;
          set({ pendingNote: { ...current, retaining: true } });
          const stored = await retain().catch(() => false);
          if (!active()) return;
          if (!stored) {
            set({ pendingNote: { ...current, failure: t("Could not keep this draft locally. Your text is still here. Retry or copy it before leaving.") } });
            return;
          }
        }
        set({ pendingNote: null });
      },
    } });

    function failed(error?: Error) {
      if (!active()) return;
      const draft = get().pendingNote!;
      const hasInput = draft.title || draft.content || draft.composing;
      const failure = error?.message ?? t("Could not start a new note. Go back and check the previous note.");
      set({
        pendingNote: hasInput ? { ...draft, failure } : null,
        ...(error && !hasInput && { error }),
      });
    }

    const ticket = await guard.prepare(id);
    if (!ticket?.unchanged()) return failed();
    // Use the snapshot from before dispatch. A refresh may include the newly
    // created note before its own response arrives.
    const { selectedNote, snapshot } = ticket.state;
    let note: Note;
    try {
      const result = await gateway.create(scope.sceneId, scope.workspaceId, notebookId, {
        title: t("Untitled note"), content: "", tags: [], icon: DEFAULT_NOTE_ICON,
      });
      if (!active()) return;
      const known = (item: Pick<Note, "notebookId" | "id">) =>
        item.notebookId === notebookId && item.id === result.note.id;
      if (!matchesWrittenNote(result?.note, notebookId, "") || (selectedNote && known(selectedNote)) ||
          snapshot.notes.some(known) || snapshot.linkTargets?.some(known) || snapshot.taggedNotes?.some(known)) {
        return failed(new Error(t("Could not verify the new note. Check the destination notebook before trying again.")));
      }
      note = result.note;
    } catch (error) {
      return failed(localize(error));
    }
    if (!active()) return;
    ready = async () => {
      if (!active() || get().pendingNote?.composing) return;
      ready = undefined;
      if (!ticket.unchanged()) {
        failed(new Error(t("The new note was saved. Your current editor was kept; open the new note from the list.")));
        return;
      }
      const draft = get().pendingNote!;
      const edited = !!(draft.title || draft.content);
      if (!edited) untouched = note;
      const caret = edited || draft.caret?.field === "content" ? draft.caret : undefined;
      set({
        selectedNote: note, selectedNotebookId: notebookId, pendingNote: null, error: null,
        dirty: false, saveState: "idle", saveDisabled: true, preview: false,
        focusTitleOnNextRender: caret ?? true,
        mode: "library", selectedTag: null, sourceOnly: false, query: "",
        expandedNotebookIds: revealNotebook(get().snapshot.notebooks, notebookId, get().expandedNotebookIds),
      });
      get().syncDraftFromNote();
      if (edited) get().setDraft({ title: draft.title || note.title, content: draft.content });
      // A requested save refreshes the list itself. A second load would clear a failure.
      if (edited && saveRequested) await get().saveEditor();
      else if (scope.isCurrent()) await get().load();
    };
    await ready();
  };
}
