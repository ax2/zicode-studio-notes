import { t } from "@zicode/studio-sdk";
import type { Note, Notebook } from "../../src/notesLogic";
import { checkImportTags } from "./field-limits";
import type { planUpdates } from "./updates";
import type { ExternalNotesPreview, ImportStrategy } from "../../src/notesStore";
import { checkNoteFileSize } from "../note-file-size";
import { invalidLibrary, snapshotBytes, tooLarge, type Library } from "./model";
import { review, type Collection } from "./review";

export type ImportResult = ExternalNotesPreview & { notebooks?: Notebook[]; skippedNotes?: number; writtenNotes?: number; note?: Note };

function materialize(library: Library, skip: Map<string, Note | null>,
  updates?: ReturnType<typeof planUpdates>, merge = false) {
  const books = new Map(library.books.map(book => [book.key, book]));
  const needed = new Set<string>();
  const ids = new Map<string, string>();
  const destinations = new Map<string, Pick<Note, "notebookId" | "id">>();
  for (const [key, note] of skip) if (note) destinations.set(key, note);
  for (const book of library.books) {
    ids.set(book.key, updates?.books.get(book.key) ?? crypto.randomUUID());
    if (!skip.size || book.notes.some(note => !skip.has(note.key))) needed.add(book.key);
    for (const note of book.notes) {
      if (!skip.has(note.key)) destinations.set(note.key, { id: updates?.notes.get(note.key)?.id ?? crypto.randomUUID(), notebookId: ids.get(book.key)! });
    }
  }
  for (const key of needed) {
    const parent = books.get(key)?.parent;
    if (parent) needed.add(parent);
  }
  const destination = (key: string) => {
    const ref = destinations.get(key);
    return ref && "zicode-note://" + ref.notebookId + "/" + ref.id;
  };
  const notebooks: Notebook[] = [];
  const notes: Note[] = [];
  const now = new Date().toISOString();
  for (const book of library.books) {
    if (!needed.has(book.key)) continue;
    if (!updates?.books.has(book.key)) notebooks.push({ id: ids.get(book.key)!, title: book.title, parentId: book.parent ? ids.get(book.parent) : null });
    for (const note of book.notes) {
      if (skip.has(note.key)) continue;
      const content = library.relink(note, destination);
      const previous = updates?.notes.get(note.key);
      const tags = previous && merge ? [...new Set([...previous.tags, ...note.tags])] : note.tags;
      checkImportTags(note.title, tags);
      const entry = previous ? {
        ...previous, version: crypto.randomUUID(), updatedAt: now, tags,
        content: merge && previous.content && content
          ? previous.content + "\n\n" + content : merge ? previous.content || content : content,
      } : {
        ...destinations.get(note.key)!, title: note.title, content, tags: note.tags,
        createdAt: note.createdAt ?? now, updatedAt: note.updatedAt ?? note.createdAt ?? now,
        version: crypto.randomUUID(),
      };
      checkNoteFileSize(entry, book.title);
      notes.push(entry);
    }
  }
  return { notebooks, notes };
}

// The gateway supplies a private clone and commits it once, using the same
// native revision guard as ordinary edits. Preview and all-skipped runs are reads.
export async function importLibrary(
  state: Collection, library: Library, confirmed?: string, strategy?: ImportStrategy,
  target?: string,
): Promise<ImportResult> {
  const updating = strategy === "merge" || strategy === "overwrite";
  if (strategy !== undefined && (!confirmed || (!updating && strategy !== "skip"))) invalidLibrary();
  if (target !== undefined && (!library.singleDocument || !confirmed || strategy === "skip" || !target)) invalidLibrary();
  const { report, matches, plan } = await review(library, state, target);
  if (confirmed === undefined) return report;
  if (confirmed !== report.digest) {
    throw Object.assign(new Error("The selected files or existing notes changed after preview. Preview the import again."), {
      code: "invalid_parameters",
    });
  }
  if (strategy === "skip" && report.ambiguousLinks)
    throw new Error(t("Some links have multiple possible destinations. Import copies to keep links within this batch."));
  const skip = strategy === "skip" ? matches : new Map<string, Note>();
  if (updating && plan.ambiguous) throw new Error(t("Multiple destinations match. Append copies or resolve duplicate titles first."));
  const { notebooks, notes } = materialize(library, skip, updating ? plan : undefined, strategy === "merge");
  if (target) {
    if (notes.length !== 1 || !report.targetNotebooks?.some(book => book.id === target)) invalidLibrary();
    notes[0].notebookId = target;
    notebooks.length = 0;
  }
  if (notebooks.length || notes.length) {
    state.books.push(...notebooks);
    const changed = new Set(updating ? plan.notes.values() : []);
    state.notes = [...notes, ...state.notes.filter(n => !changed.has(n))];
    // Reserve space for the native command envelope in either standalone mode.
    if (new TextEncoder().encode(JSON.stringify(state)).length + 128 > snapshotBytes) tooLarge();
  }
  return { ...report, notebooks, ...(updating && { writtenNotes: notes.length }), skippedNotes: skip.size, note: library.singleDocument ? notes[0] : undefined };
}

export const hasImports = (result: ImportResult) => !!result.writtenNotes || !!result.note || !!result.notebooks?.length;
