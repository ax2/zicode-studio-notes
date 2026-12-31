import { t } from "@zicode/studio-sdk";
import { editorFingerprint } from "./editor-save";
import { matchesWrittenNote } from "./note-reference";
import { conversationNoteTitle } from "./notesLogic";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

export function createChatNoteCapture({
  get,
  set,
  gateway,
  capture,
  notify,
}: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  gateway: NotesGatewayLike;
  capture(): NotesOperationScope;
  notify(message: string): void;
}) {
  // A second load would invalidate an in-flight import or sync reread.
  let pending: NotesOperationScope | undefined;
  function refreshWhenIdle(state: NotesState) {
    if (!pending || state.loading || state.transferBusy) return;
    const scope = pending;
    pending = undefined;
    if (scope.isCurrent() && !state.error) void state.load({ preserveSelection: true });
  }

  async function captureChatExchange({
    question = "",
    answer = "",
    sessionId = "",
  }: {
    question?: string;
    answer?: string;
    sessionId?: string;
  }) {
    const normalizedAnswer = String(answer).trim();
    if (!normalizedAnswer) throw new Error(t("There is no assistant response to save"));
    const scope = capture();
    // Background saves must not navigate away from a form or commit pending edits.
    const before = get();
    const editor = editorFingerprint(before);
    const canOpen = (state: NotesState) =>
      state.mode === "library" && !state.loading && !state.externalImport && !state.transferBusy &&
      !state.editorLocked && !state.dirty && !state.pendingTag && !state.pendingNote &&
      !state.attachmentTarget && !state.editorConflict && !state.error;
    let books = before.snapshot.notebooks;
    if (!books.length) {
      if (before.loading || before.transferBusy) {
        // A background lookup must not supersede the foreground list request.
        const { snapshot } = await gateway.list(scope.sceneId, scope.workspaceId, {});
        if (!snapshot) throw new Error(t("Select a notebook first"));
        books = snapshot.notebooks;
      } else {
        await before.load({ preserveSelection: true });
        if (get().error) throw get().error;
        books = get().snapshot.notebooks;
      }
    }
    if (!scope.isCurrent())
      throw new Error(t("The Notes workspace changed. Try again in the current workspace."));
    let notebook = books.find(candidate => candidate.title === t("Conversation Notes")) || books[0];
    if (!notebook) {
      const created = await gateway.createNotebook(scope.sceneId, scope.workspaceId, {
        title: t("Conversation Notes"),
      });
      notebook = created.notebook;
    }
    const normalizedQuestion = String(question).trim();
    const title = conversationNoteTitle(normalizedQuestion || normalizedAnswer);
    const provenance = [
      `> ${t("Captured from Chat")}`,
      sessionId ? `> ${t("Session")}: \`${sessionId}\`` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const body = [
      provenance,
      normalizedQuestion ? `## ${t("Question")}\n\n${normalizedQuestion}` : "",
      `## ${t("Answer")}\n\n${normalizedAnswer}`,
      `---\n${t("Continue this knowledge in Chat with the Discuss in Chat action.")}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!scope.isCurrent())
      throw new Error(t("The Notes workspace changed. Try again in the current workspace."));
    const response = await gateway.create(scope.sceneId, scope.workspaceId, notebook.id, {
      title,
      content: body,
      tags: ["chat", "captured"],
    });
    if (!matchesWrittenNote(response?.note, notebook.id, body)) {
      throw new Error(t("The save result is uncertain. Check the destination notebook before retrying."));
    }
    if (!scope.isCurrent()) return response.note;
    const state = get();
    if (!canOpen(before) || !canOpen(state) || state.selectedNote !== before.selectedNote ||
        state.selectedNotebookId !== before.selectedNotebookId || editorFingerprint(state) !== editor) {
      if (state.loading || state.transferBusy) pending = scope;
      else if (!state.error) await state.load({ preserveSelection: true });
      if (scope.isCurrent()) notify(t("Conversation saved to Notes"));
      return response.note;
    }
    const expanded = new Set(state.expandedNotebookIds);
    expanded.add(notebook.id);
    set({
      selectedNotebookId: notebook.id,
      selectedNote: response.note,
      mode: "library",
      dirty: false,
      preview: true,
      expandedNotebookIds: expanded,
      snapshot: {
        ...state.snapshot,
        notebooks: state.snapshot.notebooks.some((candidate) => candidate.id === notebook.id)
          ? state.snapshot.notebooks.map((candidate) =>
              candidate.id === notebook.id
                ? { ...candidate, noteCount: Number(candidate.noteCount || 0) + 1 }
                : candidate,
            )
          : [{ ...notebook, noteCount: 1 }, ...state.snapshot.notebooks],
        notes: [response.note, ...state.snapshot.notes.filter(n =>
          n.id !== response.note.id || n.notebookId !== response.note.notebookId)],
        tags: [...new Set([...(state.snapshot.tags || []), "chat", "captured"])],
      },
    });
    get().syncDraftFromNote();
    notify(t("Conversation saved to Notes"));
    return response.note;
  }
  return { captureChatExchange, refreshWhenIdle };
}
