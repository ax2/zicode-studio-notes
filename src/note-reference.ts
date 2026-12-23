import type { Note } from "./notesLogic";

export function isMissingNoteError(error: unknown): error is { code: "note_not_found" | "notebook_not_found" } {
  const code = (error as { code?: string } | null)?.code;
  return code === "note_not_found" || code === "notebook_not_found";
}

// Imported copies can share a note id. A different notebook is only a match
// when the saved move history names the requested location.
export function matchesNoteReference(note: Note, reference: Pick<Note, "id" | "notebookId">) {
  return note.id === reference.id && (
    note.notebookId === reference.notebookId ||
    (Array.isArray(note.previousNotebookIds) && note.previousNotebookIds.includes(reference.notebookId))
  );
}
