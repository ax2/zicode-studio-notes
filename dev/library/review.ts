import type { Note, Notebook } from "../../src/notesLogic";
import type { ExternalNotesPreview } from "../../src/notesStore";
import { textPrefix } from "../../src/note-text";
import { planUpdates } from "./updates";
import { reviewDestinations } from "./destinations";
import { checkImportTags } from "./field-limits";
import { hasAmbiguousLinks, indexDuplicates } from "./duplicates";
import { invalidLibrary, noteBytes, tooLarge, type Library } from "./model";

export type Collection = { books: Notebook[]; notes: Note[] };
const normalize = (value: string) => value.trim().toLowerCase();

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

export async function review(library: Library, state: Collection, target?: string) {
  const current = paths(state.books);
  const titles = new Map(state.books.map(book => [book.id, book.title]));
  const existing = new Set([...current.values()].map(path => path.key));
  const incoming = paths(library.books.map(book => ({ id: book.key, title: book.title, parentId: book.parent })), true);
  const duplicates = indexDuplicates(state.notes, id => current.get(id)?.key);
  const preview: ExternalNotesPreview["preview"] = library.books.map(book => {
    const path = incoming.get(book.key)!.key;
    const conflicts = [];
    for (const note of book.notes) {
      checkImportTags(note.title, note.tags);
      if (new TextEncoder().encode(note.content).length > noteBytes) tooLarge();
      const found = duplicates.find(path, note);
      if (!found) continue;
      const { match, count, sameTitle, sameContent } = found;
      conflicts.push({
        title: note.title, sameTitle, sameContent,
        existingNotebook: match ? current.get(match.notebookId)?.display ?? titles.get(match.notebookId) ?? "" : "",
        existingTitle: match?.title ?? "",
        ...(!match && { candidateCount: count }),
      });
    }
    return {
      id: book.key, title: book.title, parentId: book.parent, noteCount: book.notes.length,
      attachmentCount: 0, titleExists: existing.has(path), conflicts,
      entries: library.singleDocument ? undefined : book.notes.map(note => ({
        title: note.title, snippet: textPrefix((note.previewText ?? note.content).trim(), 120, "…").replace(/\s+/g, " "),
      })),
    };
  });
  // Include only relevant existing records. Saving an unrelated open draft
  // during confirmation should not invalidate the user's review.
  const { matches } = duplicates;
  const ambiguousLinks = hasAmbiguousLinks(library, matches);
  const first = library.books[0]?.notes[0];
  const destinations = library.singleDocument && first ? reviewDestinations(state.books, state.notes, first) : undefined;
  const plan = planUpdates(state, library, current, incoming, target);
  const revisions = library.singleDocument ? undefined : [[...plan.books], [...plan.notes].map(([key, n]) => [key, n.id, n.version]), plan.ambiguous];
  const report: ExternalNotesPreview = {
    updates: { matched: plan.notes.size, ambiguous: plan.ambiguous },
    digest: await digest([library.books, library.warnings, preview, duplicates.versions(), destinations, ambiguousLinks, revisions]),
    ...(ambiguousLinks && { ambiguousLinks }),
    preview, warnings: library.warnings, targetNotebooks: destinations?.targetNotebooks,
    sample: library.singleDocument && first
      ? { title: first.title, text: textPrefix(first.content, 420, "…") }
      : undefined,
  };
  return { report, matches, plan };
}
