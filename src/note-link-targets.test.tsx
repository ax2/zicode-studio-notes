import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent } from "./NotesApp";
import type { Note, NotesSnapshot } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

afterEach(cleanup);

const book = "751e659a-8767-479d-a734-a628b9788630";
const east = "9ff23685-44aa-4a74-a2e7-d689ffcc28ad";
const source: Note = {
  id: "current", notebookId: book, title: "Plans", tags: [],
  content: "[[Entrance]] [East](zicode-note://" + book + "/" + east + ")",
};
const hidden = { ...source, id: east, title: "Entrance", content: "East" };
const visible = { ...hidden, id: "west", content: "West", tags: ["meetup"] };
const filtered: NotesSnapshot = {
  notebooks: [{ id: book, title: "Trips" }], tags: ["meetup"], notes: [visible], taggedNotes: [visible],
};
const full = { ...filtered, notes: [hidden, visible, source] };

async function setup(unfiltered: () => Promise<NotesSnapshot>, linkTargets?: NotesSnapshot["notes"]) {
  let workspaceId = "current";
  const list = vi.fn<NotesGatewayLike["list"]>(async (_, workspace, request) => {
    if (workspace !== "current") return { snapshot: { ...filtered, notes: [], taggedNotes: [] } };
    if (request.query) return { snapshot: { ...filtered, linkTargets } };
    return { snapshot: await unfiltered() };
  });
  const get = vi.fn(async (_scene: string, _workspace: string, _book: string, id: string) =>
    ({ note: id === east ? hidden : source }));
  const gateway = {
    list, get,
    knowledge: async () => ({ snapshot: { links: [] } }),
  } as unknown as NotesGatewayLike;
  const store = createNotesStore({
    gateway, getTarget: () => ({ sceneId: "test", workspaceId }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  store.setState({ query: "West" });
  await store.getState().load();
  await store.getState().selectNote(source);
  const changeWorkspace = async () => {
    workspaceId = "next";
    await store.getState().setTarget();
  };
  return { list, get, store, changeWorkspace };
}

it.each([
  ["en", "Cannot check this title right now. Use a note ID link to open the target."],
  ["zh-CN", "暂时无法核对这个标题，请使用笔记 ID 链接打开目标笔记。"],
])("keeps a withheld title index distinct from a missing title in %s", async (locale, message) => {
  const previous = getLocale();
  setLocale(locale);
  const { store, list, get } = await setup(async () => full, []);
  try {
    const view = render(<NotesContent store={store} />);
    const link = view.getByRole("link", { name: "Entrance" });
    expect(link.title).toBe(message);
    expect(link.classList.contains("notes-wikilink-unresolved")).toBe(true);
    get.mockClear();
    fireEvent.click(link);
    expect(view.getByRole("alert").textContent).toBe(message);
    act(() => {
      setLocale(locale === "en" ? "zh-CN" : "en");
      window.dispatchEvent(new Event("zicode:locale-changed"));
    });
    expect(link.title).not.toBe(message);
    expect(view.getByRole("alert").textContent).toBe(link.title);
    expect(store.getState().selectedNote?.id).toBe(source.id);
    expect(list).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("link", { name: "East" }));
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(east));
    expect(get).toHaveBeenCalledWith("test", "current", book, east);
  } finally {
    store.getState().destroy();
    setLocale(previous);
  }
});

it("rechecks the same link when an unavailable index becomes complete", async () => {
  const { store, list } = await setup(async () => full, []);
  try {
    const view = render(<NotesContent store={store} />);
    const link = view.getByRole("link", { name: "Entrance" });
    const update = (linkTargets: NotesSnapshot["notes"]) =>
      act(() => { store.setState({ snapshot: { ...filtered, linkTargets } }); });
    update([source]);
    expect(link.title).toMatch(/尚不存在|does not exist/);
    update(full.notes);
    expect(link.title).toMatch(/有多篇|Several notes/);
    update([source, hidden]);
    expect(link.hasAttribute("title")).toBe(false);
    update([]);
    expect(link.title).toMatch(/暂时无法核对|Cannot check/);
    expect(list).toHaveBeenCalledTimes(1);
  } finally {
    store.getState().destroy();
  }
});

it("reads unfiltered summaries on demand, once per list, without disturbing the visible results", async () => {
  const { store, list } = await setup(async () => full);
  try {
    store.getState().setPreview(false);
    const view = render(<NotesContent store={store} />);
    expect(list).toHaveBeenCalledTimes(1);
    const editor = view.container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    fireEvent.change(editor, { target: { value: "[[Ent" } });
    await waitFor(() => expect(view.getAllByRole("option", { name: /Entrance/ })).toHaveLength(2));
    expect(list).toHaveBeenCalledTimes(2);
    fireEvent.change(editor, { target: { value: source.content } });
    await act(async () => { store.getState().setPreview(true); });
    const link = view.getByRole("link", { name: "Entrance" });
    expect(link.title).toMatch(/有多篇|Several notes/);
    expect(list).toHaveBeenCalledTimes(2);
    expect(store.getState().snapshot.notes).toEqual([visible]);
  } finally {
    store.getState().destroy();
  }
});

it("never promotes a single filtered result while title lookup is unavailable, but honors explicit IDs", async () => {
  const { store } = await setup(async () => { throw new Error("offline"); });
  try {
    const view = render(<NotesContent store={store} />);
    const link = view.getByRole("link", { name: "Entrance" });
    await act(async () => { await store.getState().linkLookup!(); });
    expect(link.title).toMatch(/暂时无法核对|Cannot check/);
    fireEvent.click(link);
    expect(store.getState().error?.message).toBe(link.title);
    expect(store.getState().selectedNote?.id).toBe(source.id);
    fireEvent.click(view.getByRole("link", { name: "East" }));
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(east));
  } finally {
    store.getState().destroy();
  }
});

it("ignores late title results when a newer search finishes first", async () => {
  let release!: (snapshot: NotesSnapshot) => void;
  const slow = new Promise<NotesSnapshot>(resolve => { release = resolve; });
  const { store } = await setup(vi.fn().mockReturnValueOnce(slow).mockResolvedValue(full));
  try {
    const view = render(<NotesContent store={store} />);
    const link = view.getByRole("link", { name: "Entrance" });
    expect(link.title).toMatch(/暂时无法核对|Cannot check/);
    await act(async () => {
      store.setState({ query: "other" });
      await store.getState().load();
    });
    await waitFor(() => expect(link.title).toMatch(/有多篇|Several notes/));
    await act(async () => { release(filtered); await slow; });
    expect(link.title).toMatch(/有多篇|Several notes/);
  } finally {
    store.getState().destroy();
  }
});

it("discards a pending lookup when a different workspace opens", async () => {
  let release!: (snapshot: NotesSnapshot) => void;
  const slow = new Promise<NotesSnapshot>(resolve => { release = resolve; });
  const { store, changeWorkspace } = await setup(() => slow);
  try {
    const view = render(<NotesContent store={store} />);
    const pending = store.getState().linkLookup!();
    await act(changeWorkspace);
    release(full);
    await expect(pending).resolves.toBeNull();
    expect(store.getState().linkLookup).toBeUndefined();
    expect(store.getState().snapshot.notes).toEqual([]);
    expect(view.queryByRole("link", { name: "Entrance" })).toBeNull();
  } finally {
    store.getState().destroy();
  }
});
