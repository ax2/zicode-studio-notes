import type { RefObject } from "react";
import { NoteLinkError } from "./note-links";
import { sectionIndex } from "./note-sections";
import type { NotesStore } from "./notesStore";

export async function openNoteSection(
  store: NotesStore,
  articleRef: RefObject<HTMLElement | null>,
  notebookId: string,
  id: string,
  section: string,
) {
  const state = store.getState();
  const current = state.selectedNote;
  // Local jumps use the visible draft. Cross-note jumps must pass the same
  // save, workspace, selection and identity checks as opening a whole note.
  const note = !state.loading && current?.notebookId === notebookId && current.id === id
    ? current
    : await state.selectNote({ notebookId, id, title: "", updatedAt: "" });
  if (!note) return;
  requestAnimationFrame(() => {
    const view = store.getState();
    const article = articleRef.current;
    if (view.selectedNote !== note || !view.preview || view.mode !== "library" || view.externalImport ||
      view.pendingNote || !article?.isConnected || article.closest("[hidden]")) return;
    const headings = Array.from(article.querySelectorAll<HTMLElement>("h1, h2, h3"));
    const index = sectionIndex(headings.map(node => node.textContent?.trim() ?? ""));
    const position = index.find(section);
    if (position == null) {
      store.setState({ error: new NoteLinkError("This section is missing or ambiguous. Check the note outline.") });
      return;
    }
    const heading = headings[position];
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "start" });
  });
}
