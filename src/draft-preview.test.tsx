import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { setupNotesApp } from "./notes-view";
import { NoteDraftRecovery } from "./NoteDraftRecovery";
import { draftScope, type NoteDraft } from "./draft-repository";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const target = { sceneId: "programming", workspaceId: "view-drafts" };
const note = { title: "观展安排", id: "original", notebookId: "book", content: "Saved", tags: [], version: 2 };
const first: NoteDraft = {
  id: "first", revision: "one", scope: draftScope(target), updatedAt: "2026-12-27T01:00:00.000Z",
  note, title: note.title, icon: "", content: "北门\n\n![photo](https://example.invalid/p.png)\n<a href='x'>x</a>", tags: ["门票"],
};
const second = { ...first, id: "second", content: "南门" + "行".repeat(8000) + "\n末行", tags: [] };
const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  for (const store of stores.splice(0)) store.getState().destroy();
});

async function setup(...drafts: NoteDraft[]) {
  const repository = {
    list: vi.fn(async () => ({ drafts, unreadable: 0 })),
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  const save = vi.fn(), create = vi.fn(), downloadFile = vi.fn();
  const store = createNotesStore({
    gateway: { save, create } as unknown as NotesGatewayLike, getTarget: () => target,
    draftRepository: repository, downloadFile,
  });
  stores.push(store);
  store.setState({ selectedNote: note, draftContent: note.content });
  const view = render(<NoteDraftRecovery store={store} />);
  const summary = view.container.querySelector("summary")!;
  fireEvent.click(summary);
  await waitFor(() => expect(view.container.querySelectorAll("article")).toHaveLength(drafts.length));
  return { store, view, summary, save, create, downloadFile, repository };
}

it("compares same-title drafts in place without parsing markup or touching the editor", async () => {
  const { view, store, summary, save, create, downloadFile, repository } = await setup(first, second);
  const rows = Array.from(view.container.querySelectorAll("article"), row => within(row));
  expect(view.container.querySelector("textarea")).toBeNull();
  for (const row of rows) fireEvent.click(await row.findByText(t("Draft text")));
  await waitFor(() => expect(view.getAllByRole("textbox", { name: t("Draft text") })).toHaveLength(2));
  const inputs = view.getAllByRole("textbox", { name: t("Draft text") }) as HTMLTextAreaElement[];
  expect(inputs.map(input => input.value)).toEqual([first.content, second.content]);
  expect(inputs.every(input => input.readOnly && input.translate === false)).toBe(true);
  expect(rows[0].getByText(/门票/)).toBeTruthy();
  expect(view.container.querySelector("a, img")).toBeNull();
  expect(store.getState()).toMatchObject({ draftContent: note.content, dirty: false, selectedNote: note });
  for (const action of [save, create, downloadFile, repository.put, repository.remove]) expect(action).not.toHaveBeenCalled();
  fireEvent.click(summary);
  await waitFor(() => expect(view.container.querySelector("textarea")).toBeNull());
  fireEvent.click(summary);
  await view.findAllByText(t("Draft text"));
  expect(view.container.querySelector("textarea")).toBeNull();
});

it("drops a preview on revision change and leaves an unconfirmed save protected", async () => {
  const { view, store } = await setup({ ...first, saveAttemptNotebookId: note.notebookId });
  fireEvent.click(await view.findByText(t("Draft text")));
  await view.findByDisplayValue(/北门/);
  const saveCopy = view.getByRole("button", { name: t("Save draft as new note") }) as HTMLButtonElement;
  expect(saveCopy.disabled).toBe(true);
  expect(view.getByRole("alert")).toBeTruthy();
  act(() => store.setState({ recoveryDrafts: [{ ...first, revision: "two", content: "Edited" }] }));
  expect(view.container.querySelector("textarea")).toBeNull();
  fireEvent.click(view.getByText(t("Draft text")));
  await view.findByDisplayValue("Edited");
  act(() => store.setState({ recoveryDrafts: [] }));
  expect(view.container.querySelector("textarea")).toBeNull();
});

it("clears a discard confirmation when inspecting text and distinguishes a blank body", async () => {
  const { view } = await setup({ ...first, content: "" });
  fireEvent.click(view.getByRole("button", { name: t("Discard draft") }));
  expect(view.getByText(t("Confirm discard draft"))).toBeTruthy();
  fireEvent.click(await view.findByText(t("Draft text")));
  expect(await view.findByText(t("No draft text"))).toBeTruthy();
  expect(view.getByText(t("Discard draft"))).toBeTruthy();
  expect(view.getByText(/门票/)).toBeTruthy();
});

it("keeps editor shortcuts out of the read-only draft while allowing native selection and copy", async () => {
  const { store, view } = setupNotesApp({
    gateway: {} as NotesGatewayLike, getTarget: () => target,
    draftRepository: { list: async () => ({ drafts: [first], unreadable: 0 }), put: vi.fn(), remove: vi.fn() },
  });
  const nav = document.createElement("div"), content = document.createElement("div");
  const previous = document.body.dataset.activePlugin;
  const downloadNote = vi.fn(), duplicateNote = vi.fn(), saveEditor = vi.fn();
  document.body.dataset.activePlugin = "com.zicode.notes";
  document.body.append(nav, content);
  try {
    store.setState({
      selectedNote: note, draftContent: note.content, downloadNote, duplicateNote, saveEditor, loadTrash: vi.fn(),
      snapshot: { notebooks: [{ id: "book", title: "Notebook" }], notes: [note], tags: [] },
    });
    act(() => { view.renderNavigation(nav); view.renderContent(content); });
    const sidebar = within(nav);
    fireEvent.click(await sidebar.findByText(t("Data management")));
    fireEvent.click(await sidebar.findByText(t("Local note recovery") + " · 1"));
    fireEvent.click(await sidebar.findByText(t("Draft text")));
    const text = await sidebar.findByRole("textbox", { name: t("Draft text") });
    text.focus();
    expect(fireEvent.keyDown(text, { key: "a", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(text, { key: "c", ctrlKey: true })).toBe(true);
    fireEvent.keyDown(text, { key: "d", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(text, { key: "d", metaKey: true });
    fireEvent.keyDown(document, { key: "s", ctrlKey: true });
    for (const action of [downloadNote, duplicateNote, saveEditor]) expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(content, { key: "d", ctrlKey: true, shiftKey: true });
    expect(downloadNote).toHaveBeenCalledOnce();
  } finally {
    act(() => view.destroy());
    nav.remove();
    content.remove();
    if (previous === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = previous;
  }
});

it("does not duplicate incoming editors or expose attachment placeholders", async () => {
  const { view } = await setup({ ...first, incoming: true }, { ...second, attachmentMarkdown: "[file](key)" });
  expect(await view.findByRole("textbox", { name: t("Note content") })).toBeTruthy();
  expect(view.queryByText(t("Draft text"))).toBeNull();
});
