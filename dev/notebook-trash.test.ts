import { expect, it } from "vitest";
import type { TrashEntry } from "../src/notesLogic";
import { notebookSubtreeIds } from "../src/notebook-tree";
import { createGateway } from "./gateway";

const scope = ["programming", "nested-trash"] as const;
const expected = (entry: TrashEntry) => ({
  version: entry.note.version!, deletedAt: entry.deletedAt, trashToken: entry.trashToken,
});

async function tree() {
  const api = createGateway(false);
  const seed = (await api.list(...scope, {})).snapshot!;
  const makeBook = async (title: string, icon: string, parentId?: string) =>
    (await api.createNotebook(...scope, { title, icon, parentId })).notebook;
  const root = await makeBook("Archive", "📚");
  const parent = await makeBook("Project", "📂", root.id);
  const child = await makeBook("Photos", "📸", parent.id);
  const leaf = await makeBook("Winter", "❄️", child.id);
  const sibling = await makeBook("Other", "📝", root.id);
  const write = async (book: typeof root, title: string) =>
    (await api.create(...scope, book.id, { title, content: "Body of " + title, tags: ["tag"] })).note;
  const previous = await write(child, "Earlier");
  await api.delete(...scope, previous);
  const [existing] = (await api.listTrash(...scope)).trash!;
  const report = await write(parent, "Report");
  const photo = await write(leaf, "Frozen lake");
  const other = await write(sibling, "Other");
  const order = [root.id, sibling.id, parent.id, child.id, leaf.id];
  await api.saveNotebookOrder!(...scope, null, order);
  await api.deleteNotebook(...scope, parent.id);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  const trash = async () => (await api.listTrash(...scope)).trash!;
  const restore = (entry: TrashEntry) => api.restoreTrash(...scope, entry.notebookId, entry.note.id, expected(entry));
  return { api, seed, root, parent, child, leaf, sibling, existing, report, photo, other, list, trash, restore };
}

it("moves the entire subtree to trash once, without touching siblings or earlier deletions", async () => {
  const { api, seed, root, sibling, existing, report, photo, other, list, trash } = await tree();
  const snapshot = await list();
  expect(snapshot.notebooks.map(b => b.id)).toEqual([...seed.notebooks.map(b => b.id), root.id, sibling.id]);
  expect(snapshot.notebookOrder).toEqual([root.id, sibling.id]);
  expect(snapshot.notes.map(n => n.id)).toEqual([other.id, ...seed.notes.map(n => n.id)]);
  expect((await api.get(...scope, sibling.id, other.id)).note).toEqual(other);
  const deleted = await trash();
  expect(deleted).toHaveLength(3);
  expect(deleted).toContainEqual(existing);
  expect(deleted).toContainEqual(expect.objectContaining({ note: report, notebookTitle: "Project" }));
  expect(deleted).toContainEqual(expect.objectContaining({ note: photo, notebookTitle: "Winter" }));
});

it("restores only the requested note and missing ancestors, respecting later renames", async () => {
  const { api, parent, child, leaf, existing, report, photo, list, trash, restore } = await tree();
  const { note } = await restore(existing);
  expect(note.version).not.toBe(existing.note.version);
  expect((await list()).notebooks).toEqual(expect.arrayContaining([
    { ...parent, noteCount: 0 }, { ...child, noteCount: 1 },
  ]));
  expect((await list()).notebooks.find(b => b.id === leaf.id)).toBeUndefined();
  await api.updateNotebook(...scope, { notebookId: child.id, title: "New album", icon: "🌿", parentId: parent.id });
  const target = (await trash()).find(e => e.note.id === photo.id)!;
  expect((await restore(target)).note).toEqual({ ...photo, version: expect.any(String) });
  await expect(restore(target)).rejects.toMatchObject({ code: "version_conflict" });
  const restored = (await list()).notebooks;
  expect(restored.filter(b => b.id === child.id)).toEqual([{ ...child, title: "New album", icon: "🌿", noteCount: 1 }]);
  expect(restored).toContainEqual({ ...leaf, noteCount: 1 });
  expect((await trash()).map(e => e.note.id)).toEqual([report.id]);
});

it("retains a descendant's path across separate deletes and removal of its siblings' trash", async () => {
  const { api, parent, root, child, leaf, existing, photo, list, trash, restore } = await tree();
  await api.deleteNotebook(...scope, root.id);
  await api.purgeTrash(...scope, existing.notebookId, existing.note.id, expected(existing));
  await api.emptyTrash(...scope, parent.id);
  const target = (await trash()).find(e => e.note.id === photo.id)!;
  await restore(target);
  const restored = (await list()).notebooks;
  for (const book of [root, parent, child, leaf]) {
    expect(restored.filter(b => b.id === book.id)).toEqual([{ ...book, noteCount: book === leaf ? 1 : 0 }]);
  }
  await expect(api.updateNotebook(...scope, { notebookId: root.id, title: "Cycle", icon: "", parentId: leaf.id }))
    .rejects.toMatchObject({ code: "invalid_parameters" });
  expect((await list()).notebooks).toEqual(restored);
});

it("supports old snapshots that have only a notebook title and no deletion token", async () => {
  const note = { notebookId: "old", id: "earlier", title: "Note", content: "Original", version: "1", tags: [] };
  const entry = { note, notebookId: note.notebookId, notebookTitle: "Old title", deletedAt: "2026-10-01" };
  let state = { books: [], notes: [], trash: [entry], order: null };
  const api = createGateway(true, async (_, init) => {
    const command = JSON.parse(String(init?.body));
    if (command.kind === "commit") state = command.state;
    return Response.json({ data: { revision: 2, state } });
  });
  const restored = await api.restoreTrash(...scope, note.notebookId, note.id, expected(entry));
  expect(restored.note.content).toBe(note.content);
  expect((await api.list(...scope, {})).snapshot?.notebooks).toEqual([
    { id: "old", title: "Old title", noteCount: 1 },
  ]);
});

it("visits each notebook only once for a cyclic imported branch", () => {
  expect(notebookSubtreeIds([
    { id: "a", parentId: "b", title: "A" }, { id: "b", parentId: "a", title: "B" },
    { id: "c", parentId: "b", title: "C" }, { id: "d", title: "D" },
  ], "a")).toEqual(new Set(["a", "b", "c"]));
});
