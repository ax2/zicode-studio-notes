import type { Note, NoteSource } from "../src/notesLogic";
import { exceedsByteLimit, maxNoteBytes, NoteSizeError } from "../src/note-text";

// Match the persisted fields of native/src/note_file.rs, not the JSON transport.
// In particular, the version, notebook ID and search snippet are not in the file.
export function noteBodyCapacity(note: Note) {
  const lines = ["---"];
  function field(key: string, value: unknown) {
    if (value != null) lines.push(key + ": " + JSON.stringify(value));
  }
  field("id", note.id);
  field("title", note.title);
  field("createdAt", note.createdAt);
  field("updatedAt", note.updatedAt);
  field("tags", note.tags);
  if (note.previousNotebookIds?.length)
    field("previousNotebookIds", [...new Set(note.previousNotebookIds)]);
  field("icon", note.icon);
  const source: (NoteSource & { documentRevision?: string }) | undefined = note.source;
  if (source) {
    lines.push("source:");
    for (const key of ["url", "capturedAt", "contentHash", "documentRevision", "author", "publishedAt", "siteName", "image"] as const)
      field("  " + key, source[key]);
  }
  const header = lines.join("\n") + "\n---\n\n";
  // The extra formatting newline is present even if the user's text ends in one.
  return maxNoteBytes - new TextEncoder().encode(header).length - 1;
}

export function checkNoteFileSize(note: Note, importingFrom?: string) {
  if (exceedsByteLimit(note.content, noteBodyCapacity(note))) {
    const name = importingFrom && importingFrom !== note.title ? importingFrom + " / " + note.title : note.title;
    throw new NoteSizeError(importingFrom ? name : undefined);
  }
}
