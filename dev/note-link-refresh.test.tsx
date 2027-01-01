import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { afterEach, expect, it } from "vitest";
import { NotesContent } from "../src/NotesApp";
import type { Note } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const scope = ["programming", "link-refresh"] as const;
const prefix = "参阅[[换乘";
const suffix = "|候车口]]。";
const originalLocale = getLocale();
afterEach(() => { cleanup(); setLocale(originalLocale); });

async function open(count = 11) {
  setLocale("en");
  const gateway = createGateway(false);
  const book = (await gateway.createNotebook(...scope, { title: "时刻表" })).notebook.id;
  const add = async (content: string, title = "换乘") => (await gateway.create(...scope, book, { title, content })).note;
  const notes: Note[] = [];
  for (let i = count; i > 0; i--) notes.unshift(await add("站台 " + i));
  const source = await add("原文", "行程");
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => ({ sceneId: scope[0], workspaceId: scope[1] }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(source);
  store.getState().setPreview(false);
  const view = render(<NotesContent store={store} />);
  const editor = view.container.querySelector(".notes-content-input");
  if (!(editor instanceof HTMLTextAreaElement)) throw new Error("missing editor");
  const active = () => view.container.querySelector<HTMLElement>('.notes-link-suggestion[aria-selected="true"]');
  const enter = (text = prefix) => {
    editor.focus();
    fireEvent.change(editor, { target: { value: text + suffix, selectionStart: text.length, selectionEnd: text.length } });
  };
  const key = (key: string) => fireEvent.keyDown(editor, { key });
  const reload = () => act(async () => { await store.getState().load({ preserveSelection: true, refreshOpenNote: true }); });
  const verify = async (note: Note) => {
    const url = "zicode-note://" + note.notebookId + "/" + note.id;
    const before = "参阅[候车口](" + url + ")";
    expect(editor.value).toBe(before + "。");
    await waitFor(() => expect(editor.selectionStart).toBe(before.length));
    await act(async () => {
      await store.getState().saveEditor();
      store.getState().setPreview(true);
    });
    const link = view.getByRole("link", { name: "候车口" });
    expect(link.getAttribute("href")).toBe(url);
    fireEvent.click(link);
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(note.id));
  };
  enter();
  return { gateway, notes, store, view, active, add, editor, key, reload, verify, enter };
}

it.each([
  ["insert", 10, "Enter"],
  ["remove earlier", 8, "Tab"],
  ["edit", 1, "click"],
  ["same snapshot", 9, "Tab"],
  ["first", 2, "Enter"],
] as const)("tracks the same target across a background refresh after %s", async (change, at, action) => {
  const { store, active, key, notes, gateway, add, reload, editor, verify } = await open();
  try {
    const index = change === "first" ? 0 : 8;
    if (index) key("PageDown");
    const target = notes[index];
    expect(active()?.textContent).toContain(target.content);
    if (change === "insert" || change === "first") await add("临时加开");
    if (change === "remove earlier") await gateway.delete(...scope, notes[0]);
    if (change === "edit") await gateway.save(...scope, { ...target, content: "改到北门" });
    await reload();
    const row = active();
    if (!row) throw new Error("lost selection");
    expect(row.getAttribute("aria-posinset")).toBe(String(at));
    expect(row.textContent).toContain(change === "edit" ? "改到北门" : target.content);
    expect(document.activeElement).toBe(editor);
    expect(editor.getAttribute("aria-activedescendant")).toBe(row.id);
    if (action === "click") fireEvent.click(row);
    else key(action);
    await verify(target);
  } finally { store.getState().destroy(); }
});

it.each(["delete", "rename", "move", "last"])("prevents implicit substitution after %s and allows explicit selection", async change => {
  const { store, notes, gateway, key, view, active, reload, editor, verify } = await open(change === "last" ? 1 : 11);
  try {
    if (change !== "last") key("PageDown");
    const target = change === "last" ? notes[0] : notes[8];
    if (change === "rename") await gateway.save(...scope, { ...target, title: "停运" });
    else if (change === "move") {
      const other = (await gateway.createNotebook(...scope, { title: "另一份时刻表" })).notebook;
      await gateway.moveNote(...scope, {
        notebookId: target.notebookId, noteId: target.id, expectedVersion: target.version, targetNotebookId: other.id,
      });
    } else await gateway.delete(...scope, target);
    await reload();
    expect(active()).toBeNull();
    expect(editor.hasAttribute("aria-activedescendant")).toBe(false);
    expect(view.getByText("Can’t confirm the selected note. Choose again or press Esc.")).toBeTruthy();
    expect(key("Enter")).toBe(false);
    expect(key("Tab")).toBe(false);
    expect(editor.value).toBe(prefix + suffix);
    expect(editor.selectionStart).toBe(prefix.length);
    if (change === "last") {
      key("Escape");
      expect(view.queryByText(/Choose again/)).toBeNull();
      expect(document.activeElement).toBe(editor);
      return;
    }
    if (change === "rename") {
      const button = within(view.getByRole("listbox")).getAllByRole("option")[0];
      fireEvent.click(button);
    } else {
      key("ArrowDown");
      expect(active()?.textContent).toContain(notes[0].content);
      key("Enter");
    }
    await verify(notes[0]);
  } finally { store.getState().destroy(); }
});

it("restarts at the first result on new input but not on another refresh", async () => {
  const { store, notes, gateway, key, editor, active, reload, enter, add } = await open();
  try {
    key("PageDown");
    await gateway.delete(...scope, notes[8]);
    await reload();
    await add("加班车");
    await reload();
    expect(active()).toBeNull();
    fireEvent.compositionStart(editor);
    enter("参阅[[换");
    key("Enter");
    expect(editor.value).toBe("参阅[[换" + suffix);
    fireEvent.compositionEnd(editor);
    expect(active()?.textContent).toContain("加班车");
  } finally { store.getState().destroy(); }
});
