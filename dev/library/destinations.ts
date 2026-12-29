import { t } from "@zicode/studio-sdk";
import type { Note, Notebook } from "../../src/notesLogic";
import { notebookDestinationLabels } from "../../src/notebook-destinations";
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

  const labels = notebookDestinationLabels(books, [t("Create a new notebook"), t("Choose a notebook")]);
  const targetNotebooks = books.map(({ id }, index) => {
    const risk = risks.get(id);
    return { id, title: labels[index], ...(risk && { risk }) };
  });
  // A rename to the generated label keeps the display text but changes the destination.
  const originals = books.map(({ id, title, parentId }) => [id, title, parentId]);
  return { targetNotebooks, originals, versions: versions.sort() };
}
