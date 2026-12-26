import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent, NotesNav } from "../src/NotesApp";
import { DEFAULT_NOTE_ICON, DEFAULT_NOTEBOOK_ICON } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const family = "👨‍👩‍👧‍👦";
const eight = family + "🌻";
const nine = eight + "花";
const target = { sceneId: "programming", workspaceId: "icons" };

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function fixture() {
  const gateway = createGateway(false);
  const save = vi.spyOn(gateway, "save");
  const create = vi.spyOn(gateway, "createNotebook");
  const update = vi.spyOn(gateway, "updateNotebook");
  const store = createNotesStore({
    isolated: true, gateway, getTarget: () => target,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  const read = store.getState;
  await read().load();
  const book = read().snapshot.notebooks[0];
  await read().selectNote(read().snapshot.notes[0]);
  const original = read().selectedNote!;
  const note = async () => (await gateway.get(target.sceneId, target.workspaceId, book.id, original.id)).note;
  const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
  const input = (selector: string) => container.querySelector<HTMLInputElement>(selector)!;
  return { gateway, read, input, note, original, book, save, create, update };
}

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function expectInvalid(input: HTMLInputElement) {
  expect(input.value).toBe(nine);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toContain("8");
}

it("keeps a whole family emoji in a note and allows correction without losing edits", async () => {
  const f = await fixture();
  try {
    const icon = f.input(".notes-icon-input");
    expect(icon.hasAttribute("maxlength")).toBe(false);
    type(icon, family);
    await act(() => f.read().saveEditor());
    const saved = await f.note();
    expect(saved.icon).toBe(family);
    type(f.input(".notes-title-input"), "散步");
    type(icon, nine);
    expectInvalid(icon);
    await act(() => f.read().saveEditor(true));
    await act(() => f.read().newNote());
    expect(f.read().dirty).toBe(true);
    expect(await f.note()).toEqual(saved);
    expect(f.save).toHaveBeenCalledOnce();
    type(icon, eight);
    expect(icon.hasAttribute("aria-invalid")).toBe(false);
    await act(() => f.read().saveEditor());
    expect(await f.note()).toMatchObject({
      title: "散步", icon: eight, content: saved.content, tags: saved.tags, id: saved.id,
    });
    type(icon, "");
    await act(() => f.read().saveEditor());
    expect((await f.note()).icon).toBe(DEFAULT_NOTE_ICON);
  } finally { f.read().destroy(); }
});

it("keeps valid notebook icons and the parent on create, edit and clear", async () => {
  const f = await fixture();
  try {
    await act(() => f.read().startNewNotebook(f.book.id));
    const first = f.input("#notes-new-icon");
    expect(first.hasAttribute("maxlength")).toBe(false);
    type(f.input(".notes-form input[required]"), "山水");
    type(first, nine);
    expectInvalid(first);
    fireEvent.submit(first.form!);
    expect(f.create).not.toHaveBeenCalled();
    type(first, family);
    fireEvent.submit(first.form!);
    await waitFor(() => expect(f.read().snapshot.notebooks).toHaveLength(2));
    const child = f.read().snapshot.notebooks.find(n => n.title === "山水")!;
    expect(child).toMatchObject({ icon: family, parentId: f.book.id });
    act(() => f.read().setEditingNotebook(child.id));
    const edit = f.input("#notes-edit-icon");
    expect(edit.hasAttribute("maxlength")).toBe(false);
    type(edit, nine);
    expectInvalid(edit);
    fireEvent.submit(edit.form!);
    expect(f.update).not.toHaveBeenCalled();
    type(edit, eight);
    fireEvent.submit(edit.form!);
    await waitFor(() => expect(f.read().editingNotebookId).toBeNull());
    const current = () => f.read().snapshot.notebooks.find(n => n.id === child.id);
    await waitFor(() => expect(current()).toMatchObject({ icon: eight, parentId: f.book.id }));
    act(() => f.read().setEditingNotebook(child.id));
    const clear = f.input("#notes-edit-icon");
    type(clear, "");
    fireEvent.submit(clear.form!);
    await waitFor(() => expect(current()).toMatchObject({ icon: DEFAULT_NOTEBOOK_ICON, parentId: f.book.id }));
    expect(await f.note()).toEqual(f.original);
  } finally { f.read().destroy(); }
});

it("rejects control characters, but permits a graphic joined by zero width joiners", async () => {
  const f = await fixture();
  try {
    await act(async () => {
      f.read().setDraft({ icon: "A\u0007" });
      await f.read().saveEditor();
    });
    expect(f.save).not.toHaveBeenCalled();
    expect(await f.note()).toEqual(f.original);
    type(f.input(".notes-icon-input"), "👩🏽‍💻");
    await act(() => f.read().saveEditor());
    expect((await f.note()).icon).toBe("👩🏽‍💻");
  } finally { f.read().destroy(); }
});
