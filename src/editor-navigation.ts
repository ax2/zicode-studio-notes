import { t } from "@zicode/studio-sdk";
import type { EditorTransitionGuard } from "./editor-transition";
import { isMissingNoteError } from "./note-reference";
import { duplicateNoteTitle } from "./note-text";
import { DEFAULT_NOTE_ICON, DEFAULT_NOTEBOOK_ICON } from "./notesLogic";
import type { NotesGatewayLike, NotesState } from "./notesStore";

export function createEditorNavigation({
  get,
  set,
  gateway,
  guard,
  notify,
  localize,
}: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  gateway: NotesGatewayLike;
  guard: EditorTransitionGuard;
  notify(message: string): void;
  localize(error: unknown): Error;
}) {
  async function duplicateNote() {
    const ticket = await guard.prepare();
    if (!ticket?.unchanged()) return;
    const state = ticket.state;
    const note = state.selectedNote;
    if (!note) return;
    const notebookId = note.notebookId;
    set({ loading: true, error: null });
    try {
      const response = await gateway.create(
        ticket.sceneId,
        ticket.workspaceId,
        notebookId,
        {
          title: duplicateNoteTitle(state.draftTitle.trim() || note.title),
          content: state.draftContent,
          tags: [...state.draftTags],
          icon: state.draftIcon.trim() || DEFAULT_NOTE_ICON,
        },
      );
      if (!ticket.isCurrent()) return;
      const openCopy = ticket.unchanged();
      if (openCopy) {
        const expanded = new Set(get().expandedNotebookIds);
        expanded.add(notebookId);
        set({
          selectedNote: response.note,
          selectedNotebookId: notebookId,
          dirty: false,
          preview: true,
          focusTitleOnNextRender: false,
          mode: "library",
          selectedTag: null,
          sourceOnly: false,
          query: "",
          expandedNotebookIds: expanded,
        });
        get().syncDraftFromNote();
      } else {
        notify(
          t(
            "The new note was saved. Your current editor was kept; open the new note from the list.",
          ),
        );
      }
      await get().load();
      if (openCopy && ticket.isCurrent() && !get().error) notify(t("Note duplicated"));
    } catch (error) {
      if (ticket.isCurrent()) set({ error: localize(error) });
    } finally {
      if (ticket.isCurrent()) set({ loading: false });
    }
  }
  async function openPanel(mode: "new-notebook" | "trash" | "sync-settings", parentId: string | null = null) {
    if (mode === "sync-settings" && get().mode === mode) return;
    if (await get().canDeactivate()) set({ mode, newNotebookParentId: parentId });
  }
  return {
    openTrash: () => get().dirty && isMissingNoteError(get().editorConflict)
      ? get().keepDraftAndOpenTrash()
      : openPanel("trash"),
    openSyncSettings: () => openPanel("sync-settings"),
    startNewNotebook: (parentId?: string) => openPanel("new-notebook", parentId),
    async createNotebook(title: string, icon?: string, parentId: string | null = null) {
      const normalized = title.trim();
      if (!normalized) return;
      const ticket = await guard.prepare();
      if (!ticket) return;
      set({ loading: true, error: null });
      try {
        const response = await gateway.createNotebook(ticket.sceneId, ticket.workspaceId, {
          title: normalized,
          icon: icon?.trim() || DEFAULT_NOTEBOOK_ICON,
          parentId,
        });
        if (!ticket.isCurrent()) return;
        if (ticket.unchanged()) {
          const expanded = new Set(get().expandedNotebookIds);
          expanded.add(response.notebook.id);
          if (parentId) expanded.add(parentId);
          set({
            selectedNotebookId: response.notebook.id,
            expandedNotebookIds: expanded,
            mode: "library",
          });
        }
        await get().load({ preserveSelection: true });
      } catch (error) {
        if (!ticket.isCurrent()) return;
        const friendly = localize(error);
        set({ error: friendly });
        throw friendly;
      } finally {
        if (ticket.isCurrent()) set({ loading: false });
      }
    },
    duplicateNote,
    async applyFilter({
      tag = null,
      sourceOnly = false,
    }: {
      tag?: string | null;
      sourceOnly?: boolean;
    } = {}) {
      if (!(await get().canDeactivate())) return;
      set({
        selectedNotebookId: null,
        selectedTag: tag,
        sourceOnly,
        selectedNote: null,
        dirty: false,
        editingNotebookId: null,
        mode: "library",
        query: tag === null && !sourceOnly ? "" : get().query,
      });
      await get().load({ preserveSelection: false });
    },
    async selectNotebook(id: string, expand?: boolean) {
      if (!(await get().canDeactivate())) return;
      if (expand !== undefined) get().toggleNotebookExpanded(id, expand);
      set({ selectedNotebookId: id, selectedTag: null, sourceOnly: false, mode: "library" });
    },
    async startCapture(destinationNotebookId?: string) {
      if (!(await get().canDeactivate())) return;
      const { selectedNotebookId, snapshot } = get();
      const notebookId = destinationNotebookId ?? selectedNotebookId ?? snapshot.notebooks[0]?.id;
      set({
        mode: notebookId ? "capture" : "new-notebook",
        selectedNotebookId: notebookId ?? null,
      });
    },
  };
}
