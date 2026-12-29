import type { Note } from "../../src/notesLogic";
import type { Library } from "./model";
import type { Collection } from "./review";

type Paths = Map<string, { key: string }>;
const titleKey = (book: string, title: string) => JSON.stringify([book, title.trim().toLowerCase()]);

// Content duplicates in another notebook may be skipped, never updated.
// Use full path segments for batches and an explicit notebook ID for single files.
export function planUpdates(state: Collection, library: Library, current: Paths, incoming: Paths, target?: string) {
  const byPath = new Map<string, string | null>();
  for (const [id, { key }] of current) byPath.set(key, byPath.has(key) ? null : id);
  const byTitle = new Map<string, Note | null>();
  for (const note of state.notes) {
    const key = titleKey(note.notebookId, note.title);
    byTitle.set(key, byTitle.has(key) ? null : note);
  }
  const books = new Map<string, string>();
  const notes = new Map<string, Note>();
  const seen = new Set<string>();
  let ambiguous = false;
  for (const book of library.books) {
    const dest = library.singleDocument ? target : byPath.get(incoming.get(book.key)!.key);
    if (dest === null) ambiguous = true;
    if (!dest) continue;
    books.set(book.key, dest);
    for (const note of book.notes) {
      const key = titleKey(dest, note.title);
      const match = byTitle.get(key);
      if (match === null || (match && seen.has(key))) ambiguous = true;
      if (match) notes.set(note.key, match);
      seen.add(key);
    }
  }
  return { books, notes, ambiguous };
}
