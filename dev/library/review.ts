import type { Note, Notebook } from "../../src/notesLogic";
import type { ExternalNotesPreview } from "../../src/notesStore";
import { notebookPath } from "../../src/notebook-tree";
import { invalidLibrary, noteBytes, tooLarge, type Library } from "./model";

export type Collection = { books: Notebook[]; notes: Note[] };
const normalize = (value: string) => value.trim().toLowerCase();

function excerpt(value: string, length: number) {
  if (value.length <= length) return value;
  return value.slice(0, length).replace(/[\ud800-\udbff]$/, "") + "…";
}

function paths(books: Notebook[], incoming = false) {
  const byId = new Map(books.map(book => [book.id, book]));
  const result = new Map<string, { key: string; display: string }>();
  for (const book of books) {
    const path: string[] = [];
    let cursor: Notebook | undefined = book;
    while (cursor) {
      // Deep existing paths cannot match an incoming one. Keep their notes
      // eligible for content checks without imposing import limits on them.
      if (path.length >= 32) {
        if (incoming) invalidLibrary();
        cursor = undefined;
        break;
      }
      path.unshift(cursor.title);
      if (!cursor.parentId) break;
      cursor = byId.get(cursor.parentId);
      if (!cursor && incoming) invalidLibrary();
    }
    if (cursor && !cursor.parentId) result.set(book.id, {
      key: JSON.stringify(path.map(normalize)), display: path.join(" / "),
    });
  }
  return result;
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function destinations(books: Notebook[]) {
  const byId = new Map(books.map(book => [book.id, book]));
  const counts = new Map<string, number>();
  return books.map(({ id }) => {
    const path = notebookPath(id, byId);
    const count = (counts.get(path) ?? 0) + 1;
    counts.set(path, count);
    return { id, title: count === 1 ? path : path + " (" + count + ")" };
  });
}

export async function review(library: Library, state: Collection) {
  const current = paths(state.books);
  const titles = new Map(state.books.map(book => [book.id, book.title]));
  const existing = new Set([...current.values()].map(path => path.key));
  const incoming = paths(library.books.map(book => ({ id: book.key, title: book.title, parentId: book.parent })), true);
  const byTitle = new Map<string, Note>();
  const byContent = new Map<string, Note>();
  const matches = new Map<string, Note>();
  for (const note of state.notes) {
    const path = current.get(note.notebookId);
    if (path) {
      const title = path.key + normalize(note.title);
      if (!byTitle.has(title)) byTitle.set(title, note);
    }
    if (note.content.trim() && !byContent.has(note.content)) byContent.set(note.content, note);
  }
  const preview: ExternalNotesPreview["preview"] = library.books.map(book => {
    const path = incoming.get(book.key)!.key;
    const conflicts = [];
    for (const note of book.notes) {
      if (note.tags.length > 20 || note.tags.some(tag => !tag.trim() || tag.length > 128 || [...tag].length > 64) ||
          new TextEncoder().encode(note.content).length > noteBytes) tooLarge();
      const sameTitle = byTitle.get(path + normalize(note.title));
      const match = sameTitle ?? byContent.get(note.content);
      if (!match) continue;
      matches.set(note.key, match);
      conflicts.push({
        title: note.title, sameTitle: !!sameTitle, sameContent: !!note.content.trim() && note.content === match.content,
        existingNotebook: current.get(match.notebookId)?.display ?? titles.get(match.notebookId) ?? "",
        existingTitle: match.title,
      });
    }
    return {
      id: book.key, title: book.title, parentId: book.parent, noteCount: book.notes.length,
      attachmentCount: 0, titleExists: existing.has(path), conflicts,
      entries: library.singleDocument ? undefined : book.notes.map(note => ({
        title: note.title, snippet: excerpt(note.content.trim(), 120).replace(/\s+/g, " "),
      })),
    };
  });
  // Include only relevant existing records. Saving an unrelated open draft
  // during confirmation should not invalidate the user's review.
  const versions = [...matches].map(([key, note]) => [key, note.notebookId, note.id, note.version]);
  const targetNotebooks = library.singleDocument ? destinations(state.books) : undefined;
  const first = library.books[0]?.notes[0];
  const report: ExternalNotesPreview = {
    digest: await digest([library.books, library.warnings, preview, versions, targetNotebooks]),
    preview, warnings: library.warnings, targetNotebooks,
    sample: library.singleDocument && first
      ? { title: first.title, text: excerpt(first.content, 420) }
      : undefined,
  };
  return { report, matches };
}
