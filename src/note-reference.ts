import type { Note } from "./notesLogic";

// Writes never follow moves. A host may normalize line endings, but it must
// return the entire submitted body before the recovery draft can be retired.
export function matchesWrittenNote(note: Note | undefined, notebookId: string, content: string): note is Note {
  return !!note && note.notebookId === notebookId && typeof note.id === "string" && !!note.id.trim() &&
    typeof note.title === "string" && Array.isArray(note.tags) && typeof note.content === "string" &&
    (note.content === content || note.content.replace(/\r\n?/g, "\n") === content.replace(/\r\n?/g, "\n"));
}

export function isMissingNoteError(error: unknown): error is { code: "note_not_found" | "notebook_not_found" } {
  const code = (error as { code?: string } | null)?.code;
  return code === "note_not_found" || code === "notebook_not_found";
}

// Imported copies can share a note id. A different notebook is only a match
// when the saved move history names the requested location.
export function matchesNoteReference(note: Note, reference: Pick<Note, "id" | "notebookId">) {
  return !!note && typeof note.notebookId === "string" && !!note.notebookId.trim() && note.id === reference.id && (
    note.notebookId === reference.notebookId ||
    (Array.isArray(note.previousNotebookIds) && note.previousNotebookIds.includes(reference.notebookId))
  );
}
