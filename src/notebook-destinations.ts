import { notebookPath } from "./notebook-tree";
import type { Notebook } from "./notesLogic";

// Options collapse whitespace, and different Unicode spellings can look identical.
const visibleKey = (text: string) => text.normalize().replace(/\s+/g, " ").trim();

export function notebookDestinationLabels(books: readonly Notebook[], unavailable: string[] = []) {
  const byId = new Map(books.map(book => [book.id, book]));
  const paths = books.map(book => notebookPath(book.id, byId));
  const reserved = new Set(paths.map(visibleKey));
  const used = new Set(unavailable.map(visibleKey));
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
