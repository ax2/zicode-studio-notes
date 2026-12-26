import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesNav } from "./NotesApp";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import type { Note, Notebook } from "./notesLogic";

const books: Notebook[] = [
  { id: "top", title: "旅行手册" }, { id: "branch", title: "苏州", parentId: "top" },
  { id: "leaf", title: "散步", parentId: "branch" }, { id: "other", title: "保留展开" },
  { id: "sibling", title: "杭州", parentId: "top" },
];
const note: Note = { id: "route", notebookId: "leaf", title: "平江路", content: "沿河走", tags: [], version: 1 };
const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  for (const store of stores.splice(0)) store.getState().destroy();
});

async function fixture(notebooks = books) {
  const read = vi.fn<NotesGatewayLike["get"]>(async () => ({ note }));
  const store = createNotesStore({
    gateway: { get: read, list: async () => ({ snapshot: { notebooks, notes: [note], tags: [] } }),
      knowledge: async () => ({ snapshot: { links: [] } }) } as unknown as NotesGatewayLike,
    getTarget: () => ({ sceneId: "programming", workspaceId: "notebook-reveal" }),
    notify: vi.fn(),
  });
  stores.push(store);
  await store.getState().load();
  store.setState({ expandedNotebookIds: new Set(["other"]), expandedNavSections: new Map([[t("Notebooks"), false]]) });
  return { store, read };
}

it("opens all ancestors on a successful link or quick access selection without expanding siblings", async () => {
  const { store } = await fixture();
  const view = render(<NotesNav store={store} />);
  await act(() => store.getState().openNote("leaf", "route"));
  const row = view.container.querySelector(".notes-tree-note.active")!;
  expect(row.closest("details:not([open])")).toBeNull();
  expect(row.getAttribute("aria-current")).toBe("page");
  expect(store.getState().expandedNotebookIds).toEqual(new Set(["top", "branch", "leaf", "other"]));
  act(() => {
    store.getState().toggleNotebookExpanded("top", false);
    store.setState({ recentNotes: [note] });
  });
  const shortcut = view.container.querySelector(".notes-shortcut-open")!;
  expect(shortcut.getAttribute("title")).toContain("旅行手册 / 苏州 / 散步");
  await act(async () => { fireEvent.click(shortcut); });
  expect(row.closest("details:not([open])")).toBeNull();
  expect(store.getState().expandedNotebookIds.has("sibling")).toBe(false);
});

it("uses the current branch after a move and keeps unrelated filters and expansion", async () => {
  const { store, read } = await fixture();
  read.mockResolvedValueOnce({ note: { ...note, previousNotebookIds: ["old"] } });
  store.setState({ query: "保留查询", selectedTag: "保留标签", sourceOnly: true });
  await store.getState().openNote("old", note.id);
  expect(store.getState()).toMatchObject({ query: "保留查询", selectedTag: "保留标签", sourceOnly: true, selectedNotebookId: "leaf" });
  expect(store.getState().expandedNotebookIds).toEqual(new Set(["top", "branch", "leaf", "other"]));
});

it("keeps the old tree on failed, ambiguous and late replies", async () => {
  const { store, read } = await fixture();
  read.mockRejectedValueOnce(new Error("missing"));
  await store.getState().openNote("leaf", note.id);
  await store.getState().openNote("wrong", note.id);
  expect(store.getState().expandedNotebookIds).toEqual(new Set(["other"]));
  let release!: () => void;
  read.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ note }); }));
  const opening = store.getState().openNote("leaf", note.id);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  read.mockResolvedValueOnce({ note: { ...note, id: "new", notebookId: "other" } });
  await store.getState().openNote("other", "new");
  release();
  await opening;
  expect(store.getState().expandedNotebookIds).toEqual(new Set(["other"]));
  expect(store.getState().selectedNote?.id).toBe("new");
});

it("stops at a missing or cyclic parent and never records unknown ancestors", async () => {
  for (const parentId of ["missing", "leaf"]) {
    const { store } = await fixture([{ ...books[2], parentId: "branch" }, { ...books[1], parentId }]);
    await store.getState().openNote("leaf", note.id);
    expect(store.getState().expandedNotebookIds).toEqual(new Set(["other", "leaf", "branch"]));
  }
});
