import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent } from "./NotesApp";
import { completeNoteLink, resolveNoteLink } from "./note-links";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import { wikiTitleUrl } from "./wiki-markdown";

const notebookId = "751e659a-8767-479d-a734-a628b9788630";
const here = "50000000-0000-0000-0000-000000000001";
const there = "60000000-0000-0000-0000-000000000002";
const other = "60000000-0000-0000-0000-000000000003";
const ref = (id: string) => "zicode-note://" + notebookId + "/" + id;
const section = encodeURIComponent("乘车须知");
const start = {
  notebookId, id: here, title: "导览", tags: [],
  content: "# Start\n\n[去车站](" + ref(there) + "#" + section + ")\n\n[东门](" + ref(other) +
    "#east-gate)\n\n[本篇](" + ref(here) + "#start)\n\n[第二站](" + ref(there) + "#stop-3)",
};
const station = { ...start, id: there, title: "车站", content: "## **乘车**须知\n\n## Stop\n## Stop\n### Stop-2" };
const gate = { ...start, id: other, title: "门", content: "### East Gate" };
const locale = getLocale();

afterEach(() => {
  cleanup();
  setLocale(locale);
  vi.restoreAllMocks();
});

async function setup(target = station, pause?: Promise<void>) {
  const snapshot = { notebooks: [{ id: notebookId, title: "路线" }], notes: [start, target, gate], tags: [] };
  const get = vi.fn(async (_scene: string, _workspace: string, _book: string, id: string) => {
    if (id === there) await pause;
    const note = snapshot.notes.find(n => n.id === id);
    if (!note) throw new Error("Unknown fixture note");
    return { note };
  });
  const store = createNotesStore({
    gateway: {
      get, list: async () => ({ snapshot }),
      knowledge: async () => ({ snapshot: { links: [] } }),
    } as unknown as NotesGatewayLike,
    getTarget: () => ({ sceneId: "demo", workspaceId: "route" }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(start);
  get.mockClear();
  const view = render(<NotesContent store={store} />);
  return { store, get, view, jump: (name: string) => fireEvent.click(view.getByRole("link", { name })) };
}

it.each([
  ["去车站", there, "h2", "乘车须知"],
  ["东门", other, "h3", "East Gate"],
  ["本篇", here, "h1", "Start"],
  ["第二站", there, "h2:nth-of-type(3)", "Stop"],
])("focuses the rendered destination of %s without reloading the current note", async (link, id, selector, text) => {
  const { store, get, view, jump } = await setup();
  try {
    jump(link);
    await waitFor(() => expect(document.activeElement?.textContent).toBe(text));
    expect(document.activeElement).toBe(view.container.querySelector(".notes-preview " + selector));
    const row = view.container.querySelector('.notes-outline [aria-current="location"]')?.closest("li");
    expect(row?.dataset.outlineId).toBe(document.activeElement?.id);
    expect(store.getState().selectedNote?.id).toBe(id);
    expect(get).toHaveBeenCalledTimes(id === here ? 0 : 1);
  } finally { store.getState().destroy(); }
});

it.each(["# Changed\n\n~~~\n## 乘车须知\n~~~", "## 乘车须知\n## 乘车须知"])("reports a lost section without guessing in %s", async content => {
  setLocale("en");
  const { store, view, jump } = await setup({ ...station, content });
  try {
    jump("去车站");
    const alert = await view.findByRole("alert");
    expect(alert.textContent).toContain("This section is missing or ambiguous");
    expect(store.getState().selectedNote?.id).toBe(there);
    expect(document.activeElement?.matches("h1,h2,h3")).toBe(false);
    act(() => {
      setLocale("zh-CN");
      window.dispatchEvent(new Event("zicode:locale-changed"));
    });
    expect(alert.textContent).toContain("请查看笔记目录");
  } finally { store.getState().destroy(); }
});

it("ignores a late section read after opening another destination", async () => {
  let finish!: () => void;
  const { store, get, jump } = await setup(station, new Promise<void>(done => { finish = done; }));
  try {
    jump("去车站");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    jump("东门");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("East Gate"));
    await act(async () => { finish(); });
    expect(store.getState().selectedNote?.id).toBe(other);
    expect(document.activeElement?.textContent).toBe("East Gate");
    expect(store.getState().error).toBeNull();
  } finally { finish(); store.getState().destroy(); }
});

it("keeps intervening edits and ignores the interrupted destination", async () => {
  let finish!: () => void;
  const { store, get, jump, view } = await setup(station, new Promise<void>(done => { finish = done; }));
  try {
    jump("去车站");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    act(() => {
      store.getState().setDraft({ content: start.content + "\n\n未完成的行程" });
      store.getState().cancelAutosave();
    });
    await act(async () => { finish(); });
    expect(store.getState().selectedNote?.id).toBe(here);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().draftContent).toContain("未完成的行程");
    expect(view.getByRole("alert")).toBeTruthy();
    expect(document.activeElement?.matches("h1,h2,h3")).toBe(false);
  } finally { finish(); store.getState().destroy(); }
});

it("does not focus a hidden reader after the host switches away", async () => {
  const { store, view } = await setup();
  try {
    view.container.hidden = true;
    fireEvent.click(view.getByText("去车站"));
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(there));
    await act(async () => { await new Promise(requestAnimationFrame); });
    expect(view.container.querySelector(".notes-preview h2[tabindex]")).toBeNull();
    expect(store.getState().error).toBeNull();
  } finally { store.getState().destroy(); }
});

it("completes titles resembling a section address with the selected ID", () => {
  const title = notebookId + "/" + there + "#start";
  const { next } = completeNoteLink({ value: "[[5", start: 0, cursor: 3 }, {
    note: { ...start, title }, duplicate: false,
  });
  expect(next).toBe("[" + title + "](" + ref(here) + ")");
});

it("preserves encoded title hashes and rejects malformed section references", () => {
  for (const title of ["Plan#2", notebookId + "/" + there + "#start"]) {
    const note = { ...start, title };
    expect(resolveNoteLink(wikiTitleUrl(title), [note]).target).toBe(note);
  }
  for (const tail of ["#", "#%zz", "#foo#bar", "#%00bad"]) {
    expect(resolveNoteLink(ref(there) + tail, [station]).target).toBeUndefined();
  }
  expect(resolveNoteLink(ref(there) + "#" + section, null)).toEqual({
    target: { notebookId, id: there }, section: "乘车须知",
  });
});
