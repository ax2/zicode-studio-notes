import type { Note, Notebook } from "../../src/notesLogic";
import { notebookPath } from "../../src/notebook-tree";
import type { SourceNote } from "./model";

type Risk = { sameTitle: number; sameContent: number };

export function reviewDestinations(books: Notebook[], notes: Note[], source: SourceNote) {
  const title = source.title.trim().toLowerCase();
  const hasText = !!source.content.trim();
  const risks = new Map<string, Risk>();
  const versions = [];
  // Check the selected notebook by ID, even when several share its path.
  for (const note of notes) {
    const sameTitle = note.title.trim().toLowerCase() === title;
    const sameContent = hasText && note.content === source.content;
    if (!sameTitle && !sameContent) continue;
    const risk = risks.get(note.notebookId) ?? { sameTitle: 0, sameContent: 0 };
    if (sameTitle) risk.sameTitle++;
    if (sameContent) risk.sameContent++;
    risks.set(note.notebookId, risk);
    versions.push([note.notebookId, note.id, note.version]);
  }

  const byId = new Map(books.map(book => [book.id, book]));
  const counts = new Map<string, number>();
  const targetNotebooks = books.map(({ id }) => {
    const path = notebookPath(id, byId);
    const count = (counts.get(path) ?? 0) + 1;
    counts.set(path, count);
    const risk = risks.get(id);
    return { id, title: count === 1 ? path : path + " (" + count + ")", ...(risk && { risk }) };
  });
  return { targetNotebooks, versions: versions.sort() };
}
