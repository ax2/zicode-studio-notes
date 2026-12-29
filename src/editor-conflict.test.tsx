import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesContent, NotesNav } from "./NotesApp";
import type { NoteDraft, NoteDraftRepository } from "./draft-repository";
import type { Note } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  for (const store of stores.splice(0)) store.getState().destroy();
});
const conflict = () => Object.assign(new Error("Note changed; reload before saving"), { code: "version_conflict" });

async function fixture() {
  let saved: Note = { id: "conflict-note", notebookId: "conflict-book", title: "Original", content: "Original", tags: [], version: 1 };
  const records = new Map<string, NoteDraft>();
  const repository: NoteDraftRepository = {
    list: vi.fn(async () => ({ drafts: [...records.values()], unreadable: 0 })),
    put: vi.fn(async (draft) => { records.set(draft.id, structuredClone(draft)); }),
    remove: vi.fn(async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); }),
  };
  const get = vi.fn(async () => ({ note: structuredClone(saved) }));
  const save = vi.fn(async (_scene: string, _workspace: string, note: Note) => {
    if (note.version !== saved.version) throw conflict();
    saved = { ...note, version: Number(saved.version) + 1 };
    return { note: structuredClone(saved) };
  });
  const gateway = {
    list: async () => ({ snapshot: { notebooks: [{ id: saved.notebookId, title: "Conflict book" }], notes: [saved], tags: [] } }),
    get, save, knowledge: async () => ({ snapshot: { links: [] } }),
    create: vi.fn(async (_scene: string, _workspace: string, notebookId: string, params: Partial<Note>) => ({ note: { ...saved, ...params, notebookId, id: "copy-note", version: 1 } })),
  } as unknown as NotesGatewayLike;
  const notify = vi.fn();
  const target = { sceneId: "programming", workspaceId: "conflict-workspace" };
  const store = createNotesStore({ gateway, draftRepository: repository, notify, getTarget: () => target });
  stores.push(store);
  await store.getState().load();
  await store.getState().selectNote(saved);
  store.getState().setPreview(false);
  store.getState().setDraft({ title: "My title", content: "My unsaved 中文 edits", tags: ["local"], icon: "🌱" });
  store.getState().cancelAutosave();
  saved = { ...saved, title: "Elsewhere", content: "Saved elsewhere", tags: ["remote"], version: 2 };
  await store.getState().saveEditor(true);
  expect(store.getState().dirty).toBe(true);
  expect(store.getState().editorConflict).toBeInstanceOf(Error);
  return { store, get, save, records, repository, notify, gateway, target, saved: () => saved };
}

it("reloads a conflicted dirty note from its banner and keeps an independent recovery copy", async () => {
  const { store, records, saved } = await fixture();
  await store.getState().refreshDrafts();
  const view = render(<NotesContent store={store} />);
  const button = view.container.querySelector(".notes-error-banner button") as HTMLButtonElement;
  expect(button).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(store.getState().selectedNote?.version).toBe(2));
  expect(store.getState().draftContent).toBe("Saved elsewhere");
  expect(store.getState().dirty).toBe(false);
  expect(store.getState().error).toBeNull();
  expect(store.getState().editorLocked).toBe(false);
  // Refreshing the active draft must not orphan it when a conflict copy replaces it.
  expect(records.size).toBe(1);
  const retained = [...records.values()].find((draft) => draft.content === "My unsaved 中文 edits");
  if (!retained) throw new Error("Expected retained conflict draft");
  expect(retained).toMatchObject({ title: "My title", icon: "🌱", tags: ["local"], note: { version: 1 } });
  await act(async () => {
    store.getState().setDraft({ content: "New edits on latest version" });
    store.getState().cancelAutosave();
    await store.getState().saveEditor(true);
  });
  expect(saved()).toMatchObject({ content: "New edits on latest version", version: 3 });
  await store.getState().refreshDrafts();
  expect(records.get(retained.id)?.content).toBe("My unsaved 中文 edits");
  expect(store.getState().recoveryDrafts.some((draft) => draft.id === retained.id)).toBe(true);
});

it("keeps the conflict recovery action through a notebook search refresh", async () => {
  const { store, gateway, records } = await fixture();
  const view = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
  const reload = () => view.getByRole("button", { name: t("Reload saved version") });
  expect(reload()).toBeTruthy();
  const list = vi.spyOn(gateway, "list");
  fireEvent.change(view.getByRole("searchbox", { name: t("Search notes") }), {
    target: { value: "find a different note" },
  });
  await waitFor(() => expect(list).toHaveBeenCalledWith(
    "programming", "conflict-workspace", expect.objectContaining({ query: "find a different note" }),
  ));
  await waitFor(() => expect(store.getState().loading).toBe(false));
  expect(store.getState()).toMatchObject({ dirty: true, draftContent: "My unsaved 中文 edits" });

  list.mockRejectedValueOnce(new Error("The notebook list is temporarily unavailable"));
  await act(() => store.getState().load());
  expect(view.getByText("The notebook list is temporarily unavailable")).toBeTruthy();

  fireEvent.click(reload());
  await waitFor(() => expect(store.getState().selectedNote?.version).toBe(2));
  expect(store.getState()).toMatchObject({ dirty: false, draftContent: "Saved elsewhere" });
  expect(view.queryByRole("button", { name: t("Reload saved version") })).toBeNull();
  expect([...records.values()].some((draft) => draft.content === "My unsaved 中文 edits")).toBe(true);
});

it("clears the editor conflict when changing workspaces", async () => {
  const { store, target } = await fixture();
  expect(store.getState().editorConflict).toBeInstanceOf(Error);
  target.workspaceId = "other-workspace";
  await store.getState().setTarget();
  expect(store.getState()).toMatchObject({ selectedNote: null, dirty: false, editorConflict: null });
});

it("keeps the dirty editor intact when local recovery cannot be written and supports retry", async () => {
  const { store, repository, get } = await fixture();
  const originalPut = repository.put;
  repository.put = vi.fn(async () => { throw new Error("disk full"); });
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: true, editorLocked: false, draftContent: "My unsaved 中文 edits", selectedNote: { version: 1 } });
  expect(store.getState().editorConflict).toBeInstanceOf(Error);
  expect(get).toHaveBeenCalledTimes(2);
  repository.put = originalPut;
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: false, editorConflict: null, draftContent: "Saved elsewhere" });
});

it("keeps local edits and permits retry when the saved note is unavailable", async () => {
  const { store, get, records } = await fixture();
  get.mockRejectedValueOnce(new Error("offline"));
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: true, editorLocked: false, draftContent: "My unsaved 中文 edits", selectedNote: { version: 1 } });
  expect([...records.values()].filter((draft) => draft.id.includes('"conflict"'))).toHaveLength(0);
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: false, editorConflict: null, selectedNote: { version: 2 } });
});

it("offers trash recovery if the notebook disappears between a conflict and reload", async () => {
  const { store, get, save, records } = await fixture();
  get.mockRejectedValueOnce(Object.assign(new Error("Not found"), { code: "notebook_not_found" }));
  await store.getState().reloadConflictedNote();
  expect(store.getState().editorConflict).toMatchObject({ code: "notebook_not_found" });
  store.getState().setDraft({ content: "Edits after deletion" });
  await store.getState().saveIfDirty();
  await Promise.all([store.getState().openTrash(), store.getState().keepDraftAndOpenTrash()]);
  expect(store.getState()).toMatchObject({ mode: "trash", dirty: false, editorLocked: false });
  expect(save).toHaveBeenCalledTimes(1);
  expect([...records.values()]).toMatchObject([{ content: "Edits after deletion", title: "My title", tags: ["local"], icon: "🌱" }]);
});

it("never leaves a missing note until the local draft has been written successfully", async () => {
  const { store, save, repository, records } = await fixture();
  save.mockRejectedValueOnce(Object.assign(new Error("Missing"), { code: "note_not_found" }));
  await store.getState().saveEditor();
  const put = repository.put;
  repository.put = async () => { throw new Error("Disk full"); };
  await store.getState().keepDraftAndOpenTrash();
  expect(store.getState()).toMatchObject({
    mode: "library", dirty: true, editorLocked: false, saveDisabled: false,
    draftContent: "My unsaved 中文 edits", selectedNote: { version: 1 }, editorConflict: { code: "note_not_found" },
  });
  expect(store.getState().error?.message).toBe(t("Could not keep a local copy. Your edits are still in the editor. Retry or download your draft."));
  repository.put = put;
  store.getState().setDraft({ content: "After retry" });
  await store.getState().keepDraftAndOpenTrash();
  expect(store.getState()).toMatchObject({ mode: "trash", selectedNote: null, error: null });
  expect([...records.values()]).toMatchObject([{ content: "After retry" }]);
});

it("does not switch a new workspace to trash when an earlier draft finishes writing", async () => {
  const { store, save, repository, target, notify } = await fixture();
  save.mockRejectedValueOnce(Object.assign(new Error("Missing"), { code: "note_not_found" }));
  await store.getState().saveEditor();
  await store.getState().refreshDrafts();
  let finish!: () => void;
  const put = repository.put;
  repository.put = vi.fn(put).mockImplementationOnce(async draft => {
    await new Promise<void>(resolve => { finish = resolve; });
    await put(draft);
  });
  const opening = store.getState().keepDraftAndOpenTrash();
  await waitFor(() => expect(repository.put).toHaveBeenCalledOnce());
  expect(store.getState()).toMatchObject({ editorLocked: true, mode: "library", dirty: true });
  target.workspaceId = "second";
  await store.getState().setTarget();
  finish();
  await opening;
  expect(store.getState()).toMatchObject({ editorLocked: false, mode: "library", selectedNote: null, recoveryDrafts: [] });
  expect(notify).not.toHaveBeenCalled();
});

it("deduplicates reloads and prevents typing or blur saves while recovery is being secured", async () => {
  const { store, get, save } = await fixture();
  let finish!: (value: { note: Note }) => void;
  get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const reload = store.getState().reloadConflictedNote();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(store.getState().editorLocked).toBe(true);
  await store.getState().reloadConflictedNote();
  store.getState().setDraft({ content: "Must not replace locked editor" });
  await store.getState().saveIfDirty();
  expect(save).toHaveBeenCalledTimes(1);
  expect(store.getState().draftContent).toBe("My unsaved 中文 edits");
  finish({ note: { id: "conflict-note", notebookId: "conflict-book", title: "Elsewhere", content: "Saved elsewhere", tags: [], version: 2 } });
  await reload;
  expect(get).toHaveBeenCalledTimes(2);
  expect(store.getState().editorLocked).toBe(false);
});

it("waits for an existing save before reloading instead of racing the saved version", async () => {
  const { store, gateway, get } = await fixture();
  let finish!: () => void;
  gateway.save = vi.fn(() => new Promise<{ note: Note }>((_resolve, reject) => { finish = () => reject(conflict()); }));
  const save = store.getState().saveEditor(true);
  await waitFor(() => expect(gateway.save).toHaveBeenCalledTimes(1));
  const reload = store.getState().reloadConflictedNote();
  expect(get).toHaveBeenCalledTimes(1);
  finish();
  await Promise.all([save, reload]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(store.getState()).toMatchObject({ dirty: false, editorLocked: false, selectedNote: { version: 2 } });
});

it("never replaces a different editor if the active note changes during the read", async () => {
  const { store, get } = await fixture();
  let finish!: (value: { note: Note }) => void;
  get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const reload = store.getState().reloadConflictedNote();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  store.setState({ selectedNote: { id: "other", notebookId: "other-book", title: "Other", content: "Other", tags: [] }, draftContent: "Other edits" });
  finish({ note: { id: "conflict-note", notebookId: "conflict-book", title: "Elsewhere", content: "Saved elsewhere", tags: [], version: 2 } });
  await reload;
  expect(store.getState()).toMatchObject({ selectedNote: { id: "other" }, draftContent: "Other edits", editorLocked: false });
});

it("rejects a mismatched response without replacing the conflicted note", async () => {
  const { store, get } = await fixture();
  get.mockResolvedValueOnce({ note: { id: "wrong", notebookId: "wrong", title: "Wrong", content: "Wrong", tags: [] } });
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: true, editorLocked: false, draftContent: "My unsaved 中文 edits", selectedNote: { version: 1 } });
});

it("reloads a note moved from the original notebook after retaining edits at their old location", async () => {
  const { store, get, saved, records, gateway } = await fixture();
  const moved = { ...saved(), notebookId: "destination", previousNotebookIds: ["earlier", "conflict-book"] };
  get.mockResolvedValueOnce({ note: moved });
  const list = vi.spyOn(gateway, "list").mockResolvedValueOnce({ snapshot: {
    notebooks: [{ id: moved.notebookId, title: "Destination" }], notes: [moved], tags: [],
  } });
  await store.getState().reloadConflictedNote();
  expect(list).toHaveBeenCalledOnce();
  expect(store.getState()).toMatchObject({
    dirty: false, editorConflict: null, selectedNote: moved, selectedNotebookId: "destination", draftContent: moved.content,
  });
  expect([...records.values()]).toContainEqual(expect.objectContaining({
    content: "My unsaved 中文 edits", note: expect.objectContaining({ notebookId: "conflict-book", version: 1 }),
  }));
});

it("keeps the conflicted editor when an unrelated copy has the same note id", async () => {
  const { store, get, saved } = await fixture();
  get.mockResolvedValueOnce({ note: { ...saved(), notebookId: "copy", previousNotebookIds: ["other"] } });
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({
    dirty: true, editorLocked: false, draftContent: "My unsaved 中文 edits", selectedNotebookId: "conflict-book",
  });
});

it("can save retained edits as a separate note without overwriting the saved version", async () => {
  const { store, records, saved, gateway } = await fixture();
  await store.getState().reloadConflictedNote();
  const retained = [...records.values()].find((draft) => draft.content === "My unsaved 中文 edits");
  if (!retained) throw new Error("Expected retained conflict draft");
  await store.getState().recoverDraft(retained.id, true);
  expect(gateway.create).toHaveBeenCalledWith("programming", "conflict-workspace", "conflict-book", { title: "My title", content: "My unsaved 中文 edits", icon: "🌱", tags: ["local"] });
  expect(saved()).toMatchObject({ version: 2, content: "Saved elsewhere" });
  expect(store.getState()).toMatchObject({ selectedNote: { id: "copy-note" }, draftContent: "My unsaved 中文 edits", dirty: false });
});

it.each(["save", "discard", "unconfirmed"])("refreshes a retained copy after another window chooses %s", async action => {
  const { store, records, repository, gateway, target, saved } = await fixture();
  await store.getState().reloadConflictedNote();
  const [copy] = store.getState().recoveryDrafts;
  const neighbor = { ...copy, id: "other", content: "Keep this copy" };
  await repository.put(neighbor);
  const peer = createNotesStore({ gateway, draftRepository: repository, getTarget: () => target });
  stores.push(peer);
  await peer.getState().load();
  await peer.getState().refreshDrafts();
  if (action === "unconfirmed") vi.mocked(gateway.create).mockRejectedValueOnce(new Error("No response"));
  if (action === "discard") await peer.getState().discardDraft(copy.id, copy.revision);
  else await peer.getState().recoverDraft(copy.id, true);
  if (action === "unconfirmed") expect(records.get(copy.id)?.saveAttemptNotebookId).toBe(copy.note.notebookId);
  else expect(records.has(copy.id)).toBe(false);

  await store.getState().refreshDrafts();
  const list = store.getState().recoveryDrafts;
  expect(list).toContainEqual(neighbor);
  expect(list.find(item => item.id === copy.id)).toEqual(records.get(copy.id));
  expect(store.getState()).toMatchObject({ draftContent: "Saved elsewhere", dirty: false });
  expect(saved().version).toBe(2);
  expect(gateway.create).toHaveBeenCalledTimes(action === "discard" ? 0 : 1);
});

it.each(["edit", "switch"])("rejects a stale conflict list after a local %s during refresh", async action => {
  const { store, repository, target, records } = await fixture();
  await store.getState().reloadConflictedNote();
  const [copy] = store.getState().recoveryDrafts;
  records.delete(copy.id);
  let finish!: () => void;
  vi.mocked(repository.list).mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { drafts: action === "switch" ? [copy] : [], unreadable: 0 };
  });
  const refreshing = store.getState().refreshDrafts();
  await waitFor(() => expect(finish).toBeDefined());
  if (action === "switch") {
    target.workspaceId = "another";
    await store.getState().setTarget();
  } else {
    store.getState().setDraft({ content: "Typing during refresh" });
    store.getState().cancelAutosave();
  }
  finish();
  await refreshing;
  if (action === "switch") {
    expect(store.getState().recoveryDrafts).toEqual([]);
  } else {
    expect(store.getState().recoveryDrafts).toMatchObject([{ content: "Typing during refresh" }]);
    expect(store.getState()).toMatchObject({ dirty: true, draftContent: "Typing during refresh" });
    await store.getState().refreshDrafts();
    expect([...records.values()]).toMatchObject([{ content: "Typing during refresh" }]);
  }
});

it("does not retire a cached conflict copy until recovery can be fully read", async () => {
  const { store, repository, records } = await fixture();
  await store.getState().reloadConflictedNote();
  const [copy] = store.getState().recoveryDrafts;
  records.delete(copy.id);
  vi.mocked(repository.list).mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ drafts: [], unreadable: 1 })
    .mockResolvedValueOnce({ drafts: [], unreadable: 0, migrationPending: true });
  for (let i = 0; i < 3; i++) {
    await store.getState().refreshDrafts();
    expect(store.getState().recoveryDrafts).toEqual([copy]);
    expect(store.getState().recoveryError).toBeTruthy();
  }
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryDrafts).toEqual([]);
});

it("serializes saves requested in the same event turn", async () => {
  const { store, gateway } = await fixture();
  const selected = store.getState().selectedNote;
  if (!selected) throw new Error("Expected selected note");
  const current = { ...selected, version: 2 };
  store.setState({ selectedNote: current, error: null });
  let finish!: () => void;
  gateway.save = vi.fn(() => new Promise<{ note: Note }>((resolve) => { finish = () => resolve({ note: { ...current, content: "My unsaved 中文 edits", version: 3 } }); }));
  const first = store.getState().saveEditor(true);
  const second = store.getState().saveEditor(true);
  await waitFor(() => expect(gateway.save).toHaveBeenCalled());
  expect(gateway.save).toHaveBeenCalledTimes(1);
  finish();
  await Promise.all([first, second]);
  expect(gateway.save).toHaveBeenCalledTimes(1);
  expect(store.getState().dirty).toBe(false);
});
