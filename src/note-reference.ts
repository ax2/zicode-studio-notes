import type { Note } from "./notesLogic";

// Imported copies can share a note id. A different notebook is only a match
// when the saved move history names the requested location.
export function matchesNoteReference(note: Note, reference: Pick<Note, "id" | "notebookId">) {
  return note.id === reference.id && (
    note.notebookId === reference.notebookId ||
    (Array.isArray(note.previousNotebookIds) && note.previousNotebookIds.includes(reference.notebookId))
  );
}
