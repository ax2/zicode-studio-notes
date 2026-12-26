import { t } from "@zicode/studio-sdk";
import type { Note, Notebook } from "../../src/notesLogic";
import { notebookPath } from "../../src/notebook-tree";
import type { SourceNote } from "./model";

type Risk = { sameTitle: number; sameContent: number };

// Options collapse whitespace, and different Unicode spellings can look identical.
const visibleKey = (text: string) => text.normalize().replace(/\s+/g, " ").trim();

function destinationLabels(books: Notebook[]) {
  const byId = new Map(books.map(book => [book.id, book]));
  const paths = books.map(book => notebookPath(book.id, byId));
  const reserved = new Set(paths.map(visibleKey));
  const used = new Set([t("Create a new notebook"), t("Choose a notebook")].map(visibleKey));
  const next = new Map<string, number>();
  return paths.map(path => {
    const key = visibleKey(path);
    if (!used.has(key)) {
      used.add(key);
      return path;
    }
    // Leave original names such as "Reading (2)" available even if they come last.
    let number = next.get(key) ?? 2;
    let label: string;
    do {
      label = path.trimEnd() + " (" + number++ + ")";
    } while (reserved.has(visibleKey(label)) || used.has(visibleKey(label)));
    next.set(key, number);
    used.add(visibleKey(label));
    return label;
  });
}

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

  const labels = destinationLabels(books);
  const targetNotebooks = books.map(({ id }, index) => {
    const risk = risks.get(id);
    return { id, title: labels[index], ...(risk && { risk }) };
  });
  // A rename to the generated label keeps the display text but changes the destination.
  const originals = books.map(({ id, title, parentId }) => [id, title, parentId]);
  return { targetNotebooks, originals, versions: versions.sort() };
}
