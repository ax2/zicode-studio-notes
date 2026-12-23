import type { Notebook } from "./notesLogic";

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
