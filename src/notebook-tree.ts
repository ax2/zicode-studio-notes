import type { Notebook } from "./notesLogic";

export function notebookTrail(id: string, notebooks: ReadonlyMap<string, Notebook>) {
  const path: Notebook[] = [];
  const seen = new Set<string>();
  let book = notebooks.get(id);
  while (book && !seen.has(book.id)) {
    seen.add(book.id);
    path.push(book);
    book = book.parentId ? notebooks.get(book.parentId) : undefined;
  }
  return path.reverse();
}

export function notebookPath(id: string, notebooks: ReadonlyMap<string, Notebook>) {
  return notebookTrail(id, notebooks).map(book => book.title).join(" / ") || id;
}

export function revealNotebook(books: Notebook[], id: string, expanded: Set<string>) {
  const result = new Set(expanded);
  result.add(id);
  const byId = new Map(books.map(book => [book.id, book]));
  for (const book of notebookTrail(id, byId)) result.add(book.id);
  return result;
}

export function buildChildrenByParent(notebooks: readonly Notebook[]): Map<string | null, Notebook[]> {
  const childrenByParent = new Map<string | null, Notebook[]>();
  for (const notebook of notebooks) {
    const key = notebook.parentId ?? null;
    const siblings = childrenByParent.get(key) ?? [];
    siblings.push(notebook);
    childrenByParent.set(key, siblings);
  }
  return childrenByParent;
}

/** Include the root, visiting each id once even if a broken import contains a cycle. */
export function notebookSubtreeIds(notebooks: readonly Notebook[], rootId: string): Set<string> {
  const children = buildChildrenByParent(notebooks);
  const ids = new Set([rootId]);
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child.id);
  }
  return ids;
}
