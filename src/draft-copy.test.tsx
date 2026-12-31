import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NoteDraftRecovery } from "./NoteDraftRecovery";
import { NotesContent } from "./NotesApp";
import { AUTOSAVE_DELAY_MS } from "./notesLogic";
import { draftScope, type NoteDraft } from "./draft-repository";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => { cleanup(); for (const store of stores.splice(0)) store.getState().destroy(); });
async function fixture() {
  const target = { sceneId: "programming", workspaceId: "copy-workspace" };
  const draft: NoteDraft = {
    id: "copy-draft", revision: "original", scope: draftScope(target), updatedAt: new Date().toISOString(),
    title: "Recovered writing", content: "Keep these edits 中文", icon: "📝", tags: ["local"],
    note: { id: "original-note", notebookId: "copy-book", title: "Original", content: "Original", tags: [], version: 1 },
  };
  const records = new Map([[draft.id, structuredClone(draft)]]);
  const notes: Array<{ id: string; notebookId: string; title: string; content: string; tags: string[] }> = [];
  const repository = {
    list: vi.fn(async () => ({ drafts: [...records.values()], unreadable: 0 })),
    put: vi.fn(async (value: NoteDraft) => { records.set(value.id, structuredClone(value)); }),
    remove: vi.fn(async (id: string, revision: string) => { if (records.get(id)?.revision === revision) records.delete(id); }),
  };
  let loseResponse = true;
  const create = vi.fn(async (_scene: string, _workspace: string, notebookId: string, input: { title: string; content: string; tags: string[] }) => {
    const note = { ...input, id: `copy-${notes.length + 1}`, notebookId };
    notes.push(note);
    if (loseResponse) { loseResponse = false; throw new Error("Response lost after commit"); }
    return { note };
  });
  const save = vi.fn(async (_scene: string, _workspace: string, note: NoteDraft["note"]) => ({ note: { ...note, version: 2 } }));
  const gateway = {
    create,
    save,
    get: async () => ({ note: structuredClone(draft.note) }),
    knowledge: async () => ({ snapshot: { links: [] } }),
    list: async () => ({ snapshot: { notebooks: [{ id: "copy-book", title: "Recovery book" }], notes, tags: [] } }),
  } as unknown as NotesGatewayLike;
  async function open() {
    const store = createNotesStore({ gateway, draftRepository: repository, getTarget: () => target });
    stores.push(store);
    await store.getState().load();
    await store.getState().refreshDrafts();
    return store;
  }
  return { store: await open(), open, draft, records, repository, create, save, notes, gateway, allowSuccess: () => { loseResponse = false; } };
}

it("saves an explicit recovery copy without replacing a protected sync form", async () => {
  const { store, draft, records, notes, allowSuccess } = await fixture();
  allowSuccess();
  await store.getState().openSyncSettings();
  const check = vi.fn(async () => false);
  store.getState().syncLeaveGuard.current = check;
  await store.getState().recoverDraft(draft.id, true);
  expect(notes.map(item => item.content)).toEqual([draft.content]);
  expect(records.size).toBe(0);
  expect(store.getState().mode).toBe("sync-settings");
  expect(check).not.toHaveBeenCalled();
});

it.each(["ordinary", "incoming"])("does not mark a locally invalid %s draft as an uncertain write", async kind => {
  const { store, draft, records, create, repository } = await fixture();
  const title = "🌻".repeat(201);
  if (kind === "incoming") await store.getState().receiveIncomingDraft({ title, content: "body" }, () => true);
  else records.set(draft.id, { ...draft, title });
  await store.getState().refreshDrafts();
  const invalid = store.getState().recoveryDrafts.find(item => item.title === title)!;
  repository.put.mockClear();
  if (kind === "incoming") await store.getState().saveIncomingDraft(invalid.id, "copy-book");
  else await store.getState().recoverDraft(invalid.id, true);
  expect(create).not.toHaveBeenCalled();
  expect(repository.put).not.toHaveBeenCalled();
  expect(records.get(invalid.id)).toEqual(invalid);
  expect(store.getState().editorCopyPaused).toBe(false);
});

it("shows the title limit before saving and accepts a corrected 200-codepoint draft", async () => {
  const { store, create, records, allowSuccess } = await fixture();
  allowSuccess();
  await store.getState().receiveIncomingDraft({ title: "🌻".repeat(201), content: "body" }, () => true);
  const view = render(<NoteDraftRecovery store={store} />);
  await act(async () => {});
  const editor = view.container.querySelector(".notes-incoming-draft")!;
  const target = editor.querySelector("select")!;
  const save = within(editor as HTMLElement).getByText(t("Save draft as new note")) as HTMLButtonElement;
  fireEvent.change(target, { target: { value: "copy-book" } });
  expect(save.disabled).toBe(true);
  expect(editor.querySelector('[role="alert"]')?.textContent).toContain("200");
  const title = "🌻".repeat(200);
  fireEvent.change(editor.querySelector("input")!, { target: { value: "  " + title + "  " } });
  await act(() => store.getState().refreshDrafts());
  expect(target.value).toBe("copy-book");
  expect(editor.querySelector('[role="alert"]')).toBeNull();
  expect(save.disabled).toBe(false);
  await act(async () => { fireEvent.click(save); });
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][3].title).toBe(title);
  expect([...records.values()].some(item => item.incoming)).toBe(false);
});

it("never autosaves a failed save-as-new attempt back over the original", async () => {
  const { store, draft, records, create, save } = await fixture();
  await store.getState().recoverDraft(draft.id);
  store.getState().setDraft({ content: "Only in the active editor" });
  store.getState().cancelAutosave();
  await store.getState().refreshDrafts();
  const active = store.getState().recoveryDrafts.find(item => item.id !== draft.id)!;
  vi.useFakeTimers();
  try {
    await store.getState().recoverDraft(active.id, true);
    expect(create).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 1);
    expect(save).not.toHaveBeenCalled();
    expect(records.get(active.id)?.saveAttemptNotebookId).toBe("copy-book");
    store.getState().setDraft({ content: "More editing after a lost reply" });
    await store.getState().saveIfDirty();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 1);
    expect(save).not.toHaveBeenCalled();
    expect(records.get(active.id)?.content).toBe("More editing after a lost reply");
    await store.getState().saveEditor();
    expect(save).toHaveBeenCalledOnce();
    expect(store.getState()).toMatchObject({ dirty: false, editorCopyPaused: false });
    store.getState().setDraft({ content: "Another change after explicit save" });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 1);
    expect(save).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it.each(["before", "during"])("keeps a copy edited %s an earlier original save protected when its receipt arrives late", async when => {
  const { store, draft, create, save, records } = await fixture();
  await store.getState().recoverDraft(draft.id);
  let release!: () => void;
  save.mockImplementationOnce(async (_scene, _workspace, note) => {
    await new Promise<void>(resolve => { release = resolve; });
    return { note: { ...note, version: 2 } };
  });
  const edit = () => store.getState().setDraft({ content: "Version selected for the copy" });
  if (when === "before") edit();
  const earlier = store.getState().saveEditor(true);
  if (when === "during") edit();
  await store.getState().refreshDrafts();
  const active = store.getState().recoveryDrafts.find(item => item.id !== draft.id)!;
  await store.getState().recoverDraft(active.id, true);
  expect(create).toHaveBeenCalledOnce();
  release();
  await earlier;
  await store.getState().saveIfDirty();
  await store.getState().refreshDrafts();
  expect(save).toHaveBeenCalledOnce();
  expect(store.getState()).toMatchObject({ dirty: true, editorCopyPaused: true, draftContent: "Version selected for the copy" });
  expect(records.get(active.id)?.saveAttemptNotebookId).toBe("copy-book");
});

it("does not offer a second copy by reopening a draft with an uncertain create", async () => {
  const { store, draft, open, create, save, records } = await fixture();
  await store.getState().recoverDraft(draft.id, true);
  const reopened = await open();
  await reopened.getState().recoverDraft(draft.id);
  await reopened.getState().refreshDrafts();
  expect(reopened.getState().recoveryDrafts).toHaveLength(1);
  expect(records.size).toBe(1);
  reopened.getState().setDraft({ content: "Continued from an uncertain copy" });
  await reopened.getState().refreshDrafts();
  const active = reopened.getState().recoveryDrafts.find(item => item.id !== draft.id)!;
  expect(active.saveAttemptNotebookId).toBe("copy-book");
  await reopened.getState().recoverDraft(active.id, true);
  await reopened.getState().saveIfDirty();
  expect(create).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

it("keeps a single recoverable revision when the editor is reopened and left unchanged", async () => {
  const { store, draft, records, open, save, create } = await fixture();
  await store.getState().recoverDraft(draft.id);
  await store.getState().refreshDrafts();
  expect([...records.values()]).toEqual([draft]);
  await store.getState().recoverDraft(draft.id, true);
  await store.getState().reloadConflictedNote();
  expect(store.getState().dirty).toBe(false);
  expect(store.getState().error).toBeNull();
  const pending = records.get(draft.id);
  expect(pending?.saveAttemptNotebookId).toBe("copy-book");
  expect(records.size).toBe(1);
  const peer = await open();
  await peer.getState().recoverDraft(draft.id);
  await peer.getState().saveIfDirty();
  await peer.getState().reloadConflictedNote();
  expect(create).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
  expect([...records.values()]).toEqual([pending]);
  peer.getState().setDraft({ content: "Change to original after reload" });
  await peer.getState().saveEditor();
  await peer.getState().refreshDrafts();
  expect([...records.values()]).toEqual([pending]);
});

it("keeps the editor open when an uncertain draft disappeared and cannot be retained again", async () => {
  const { store, draft, records, repository, save, create } = await fixture();
  await store.getState().recoverDraft(draft.id);
  await store.getState().recoverDraft(draft.id, true);
  records.delete(draft.id);
  repository.put.mockRejectedValueOnce(new Error("Disk full"));
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: true, editorCopyPaused: true, draftContent: draft.content });
  await store.getState().saveIfDirty();
  expect(save).not.toHaveBeenCalled();
  await store.getState().reloadConflictedNote();
  expect(store.getState()).toMatchObject({ dirty: false, editorCopyPaused: false, draftContent: "Original" });
  expect([...records.values()]).toEqual([expect.objectContaining({ content: draft.content, saveAttemptNotebookId: "copy-book" })]);
  expect(store.getState().recoveryDrafts).toEqual([...records.values()]);
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryDrafts).toEqual([...records.values()]);
  expect(create).toHaveBeenCalledOnce();
});

it("does not fall back to the original if storage rejects preparation of its copy", async () => {
  const { store, draft, repository, records, create, save } = await fixture();
  await store.getState().recoverDraft(draft.id);
  repository.put.mockRejectedValueOnce(new Error("Storage full"));
  await store.getState().recoverDraft(draft.id, true);
  await store.getState().saveIfDirty();
  expect(save).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(store.getState()).toMatchObject({ dirty: true, editorCopyPaused: true });
  expect([...records.values()]).toEqual([draft]);
});

it("lets the user return to the original after a lost copy response and keeps the retry warning", async () => {
  const { store, draft, save, create, records } = await fixture();
  await store.getState().recoverDraft(draft.id);
  store.getState().setDraft({ content: "Uncertain copy content" });
  store.getState().cancelAutosave();
  await store.getState().refreshDrafts();
  const active = store.getState().recoveryDrafts.find(item => item.id !== draft.id)!;
  await store.getState().recoverDraft(active.id, true);
  const view = render(<NotesContent store={store} />);
  expect(view.getByText(t("Autosave to the original note is paused. Check the destination notebook. Choose Save to update the original."))).toBeTruthy();
  fireEvent.blur(window);
  await act(() => store.getState().load());
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: t("Reload saved version") }));
  await waitFor(() => expect(store.getState().dirty).toBe(false));
  expect(store.getState()).toMatchObject({ editorCopyPaused: false, draftContent: "Original", error: null });
  const retained = [...records.values()].find(item => item.id.includes('"conflict"'))!;
  expect(retained).toMatchObject({ content: "Uncertain copy content", saveAttemptNotebookId: "copy-book" });
  await act(() => store.getState().recoverDraft(retained.id, true));
  expect(create).toHaveBeenCalledOnce();
  await act(async () => {
    store.getState().setDraft({ content: "A new edit on the original" });
    await store.getState().saveIfDirty();
  });
  expect(save).toHaveBeenCalledOnce();
  expect(records.get(retained.id)).toEqual(retained);
});

it("keeps the unrelated editor on its normal autosave schedule when an incoming copy fails", async () => {
  const { store, draft, save } = await fixture();
  await store.getState().recoverDraft(draft.id);
  await store.getState().receiveIncomingDraft({ title: "Incoming", content: "Independent" }, () => true);
  const incoming = store.getState().recoveryDrafts.find(item => item.incoming)!;
  vi.useFakeTimers();
  try {
    await store.getState().saveIncomingDraft(incoming.id, "copy-book");
    expect(store.getState().editorCopyPaused).toBe(false);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 1);
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][2].content).toBe(draft.content);
  } finally { vi.useRealTimers(); }
});

it("does not create another ordinary recovery copy after a lost save response", async () => {
  const { store, draft, create, notes, records } = await fixture();
  await store.getState().recoverDraft(draft.id, true);
  expect(notes).toHaveLength(1);
  await store.getState().refreshDrafts();
  await store.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledTimes(1);
  expect(records.get(draft.id)).toMatchObject({ content: "Keep these edits 中文", saveAttemptNotebookId: "copy-book" });
});

it.each(["ordinary", "incoming"])("only creates one copy when two windows save the same %s draft", async kind => {
  const { store, open, create, notes, draft, allowSuccess, records } = await fixture();
  allowSuccess();
  if (kind === "incoming") {
    await store.getState().receiveIncomingDraft({ title: "Shared draft", content: "Shared text" }, () => true);
  }
  const id = kind === "ordinary" ? draft.id : store.getState().recoveryDrafts.find(item => item.incoming)!.id;
  const peer = await open();
  const save = (view: typeof store) => kind === "ordinary"
    ? view.getState().recoverDraft(id, true)
    : view.getState().saveIncomingDraft(id, "copy-book");
  await Promise.all([save(store), save(peer)]);

  expect(create).toHaveBeenCalledOnce();
  expect(notes).toHaveLength(1);
  expect(records.has(id)).toBe(false);
  const stale = [store, peer].find(view => !view.getState().selectedNote)!;
  expect(stale.getState().recoveryError).toBeTruthy();
  await stale.getState().refreshDrafts();
  expect(stale.getState().recoveryDrafts.some(item => item.id === id)).toBe(false);
});

it("does not recreate an incoming draft already saved by a peer", async () => {
  const { store, open, create, allowSuccess, records } = await fixture();
  allowSuccess();
  await store.getState().receiveIncomingDraft({ title: "Shared draft", content: "Shared text" }, () => true);
  const id = store.getState().recoveryDrafts.find(item => item.incoming)!.id;
  const peer = await open();
  await peer.getState().saveIncomingDraft(id, "copy-book");
  await store.getState().saveIncomingDraft(id, "copy-book");
  expect(create).toHaveBeenCalledOnce();
  expect(records.has(id)).toBe(false);
  expect(store.getState().recoveryError).toBeTruthy();
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryDrafts.some(item => item.id === id)).toBe(false);
});

it("keeps the same incoming textarea and selection when an edit becomes a separate draft", async () => {
  const { store, open, records } = await fixture();
  await store.getState().receiveIncomingDraft({ title: "Shared draft", content: "Shared text" }, () => true);
  const id = store.getState().recoveryDrafts.find(item => item.incoming)!.id;
  const peer = await open();
  const view = render(<NoteDraftRecovery store={peer} />);
  fireEvent.click(view.container.querySelector("summary")!);
  const input = await view.findByRole("textbox", { name: t("Note content") }) as HTMLTextAreaElement;
  store.getState().updateIncomingDraft(id, { content: "Peer revision" });
  await store.getState().refreshDrafts();
  input.focus();
  fireEvent.change(input, { target: { value: "Local edit" } });
  input.setSelectionRange(2, 6, "backward");
  await act(() => peer.getState().refreshDrafts());
  expect(document.activeElement).toBe(input);
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 6, "backward"]);
  fireEvent.change(input, { target: { value: "Continued typing" } });
  await act(() => peer.getState().refreshDrafts());
  expect(records.get(id)?.content).toBe("Peer revision");
  expect([...records.values()].some(draft => draft.content === "Continued typing")).toBe(true);
});

it("does not overwrite a peer's uncertain attempt or acknowledge a newer revision", async () => {
  const { store, open, draft, records, create } = await fixture();
  const peer = await open();
  await store.getState().recoverDraft(draft.id, true);
  const attempted = records.get(draft.id)!;
  await peer.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledOnce();
  expect(records.get(draft.id)).toEqual(attempted);
  await peer.getState().refreshDrafts();
  expect(peer.getState().recoveryDrafts).toContainEqual(attempted);
  const newer = { ...attempted, revision: "peer-edit", content: "Edited in another window" };
  records.set(draft.id, newer);
  await peer.getState().acknowledgeDraftSave(draft.id);
  expect(records.get(draft.id)).toEqual(newer);
  expect(peer.getState().recoveryError).toBeTruthy();
});

it.each(["typing", "closing the editor"])(
  "keeps an uncertain copy blocked after %s rewrites the active draft",
  async (action) => {
    const { store, draft, records, create, open } = await fixture();
    await store.getState().recoverDraft(draft.id);
    store.getState().setDraft({ content: "Active edits" });
    store.getState().cancelAutosave();
    await store.getState().refreshDrafts();
    const active = store.getState().recoveryDrafts.find(item => item.content === "Active edits")!;
    await store.getState().recoverDraft(active.id, true);
    expect(records.get(active.id)?.saveAttemptNotebookId).toBe("copy-book");
    const latest = action === "typing" ? "More edits" : "Active edits";
    if (action === "typing") {
      store.getState().setDraft({ content: latest });
      store.getState().cancelAutosave();
      await store.getState().refreshDrafts();
    } else {
      const previous = records.get(active.id)?.revision;
      store.getState().destroy();
      await waitFor(() => expect(records.get(active.id)?.revision).not.toBe(previous));
    }
    expect(records.get(active.id)).toMatchObject({ content: latest, saveAttemptNotebookId: "copy-book" });
    const reopened = await open();
    await reopened.getState().recoverDraft(active.id, true);
    expect(create).toHaveBeenCalledTimes(1);
    await reopened.getState().acknowledgeDraftSave(active.id);
    await reopened.getState().recoverDraft(active.id, true);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][3].content).toBe(latest);
  },
);

it.each(["typing", "saving the original"])("ignores a late acknowledgement after %s", async action => {
  const { store, draft, repository, records, create } = await fixture();
  await store.getState().recoverDraft(draft.id);
  store.getState().setDraft({ content: "Edited recovery" });
  store.getState().cancelAutosave();
  await store.getState().refreshDrafts();
  const active = store.getState().recoveryDrafts.find(item => item.id !== draft.id)!;
  await store.getState().recoverDraft(active.id, true);
  store.getState().cancelAutosave();
  let release!: () => void;
  repository.put.mockImplementationOnce(value => new Promise<void>(resolve => {
    release = () => { records.set(value.id, structuredClone(value)); resolve(); };
  }));
  const acknowledge = store.getState().acknowledgeDraftSave(active.id);
  await waitFor(() => expect(release).toBeTypeOf("function"));
  if (action === "typing") {
    store.getState().setDraft({ content: "New text during acknowledgement" });
    store.getState().cancelAutosave();
  } else {
    await store.getState().saveEditor();
    expect(store.getState().dirty).toBe(false);
  }
  release();
  await acknowledge;
  await store.getState().refreshDrafts();
  const latest = store.getState().recoveryDrafts.find(item => item.id === active.id);
  if (action === "typing") expect(latest?.content).toBe("New text during acknowledgement");
  else expect(latest).toBeUndefined();
  expect(records.get(active.id)).toEqual(latest);
  await store.getState().recoverDraft(active.id, true);
  expect(create).toHaveBeenCalledOnce();
});

it("does not call the Host if the save attempt cannot be persisted", async () => {
  const { store, draft, repository, create, records } = await fixture();
  repository.put.mockRejectedValueOnce(new Error("Storage unavailable"));
  await store.getState().recoverDraft(draft.id, true);
  expect(create).not.toHaveBeenCalled();
  expect(records.get(draft.id)).toMatchObject({ content: "Keep these edits 中文" });
  expect(records.get(draft.id)?.saveAttemptNotebookId).toBeUndefined();
});

it("keeps replay blocked in a newly created store until acknowledged", async () => {
  const { store, draft, open, create, records } = await fixture();
  await store.getState().recoverDraft(draft.id, true);
  const restored = await open();
  await restored.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledTimes(1);
  await restored.getState().acknowledgeDraftSave(draft.id);
  expect(records.get(draft.id)?.saveAttemptNotebookId).toBeUndefined();
  await restored.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledTimes(2);
  expect(records.has(draft.id)).toBe(false);
});

it("exposes the destination and requires explicit acknowledgement in the recovery panel", async () => {
  const { store, draft, create } = await fixture();
  const view = render(<NoteDraftRecovery store={store} />);
  await act(async () => { await store.getState().recoverDraft(draft.id, true); });
  const article = view.getByText(draft.title).closest("article");
  if (!article) throw new Error("Missing recovery draft");
  const area = within(article);
  expect(area.getByRole("alert").textContent).toContain("Recovery book");
  const save = area.getByRole("button", { name: t("Save draft as new note") }) as HTMLButtonElement;
  const allow = area.getByRole("button", { name: t("Allow another attempt") }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(allow.disabled).toBe(true);
  fireEvent.click(save);
  expect(create).toHaveBeenCalledTimes(1);
  fireEvent.click(area.getByRole("checkbox"));
  fireEvent.click(allow);
  await waitFor(() => expect(save.disabled).toBe(false));
  expect(area.queryByRole("alert")).toBeNull();
});

it("retains the attempt when acknowledgement persistence fails", async () => {
  const { store, draft, create, repository, records } = await fixture();
  await store.getState().recoverDraft(draft.id, true);
  repository.put.mockRejectedValueOnce(new Error("Storage unavailable"));
  await store.getState().acknowledgeDraftSave(draft.id);
  await store.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledTimes(1);
  expect(records.get(draft.id)?.saveAttemptNotebookId).toBe("copy-book");
});

it("cleans up a recovery copy only after a successful Host response", async () => {
  const { store, draft, records, allowSuccess, notes } = await fixture();
  allowSuccess();
  await store.getState().recoverDraft(draft.id, true);
  expect(notes).toHaveLength(1);
  expect(records.has(draft.id)).toBe(false);
  expect(store.getState()).toMatchObject({ dirty: false, editorLocked: false, recoveryBusy: false, selectedNote: { content: "Keep these edits 中文" } });
});

it.each(["local", "peer"])("resets discard confirmation after a %s edit to the same incoming draft", async source => {
  const { store, open, records } = await fixture();
  await store.getState().receiveIncomingDraft({ title: "Shared draft", content: "Initial" }, () => true);
  const id = store.getState().recoveryDrafts.find(item => item.incoming)!.id;
  const writer = source === "local" ? store : await open();
  const view = render(<NoteDraftRecovery store={store} />);
  fireEvent.click(view.container.querySelector("summary")!);
  const area = within((await view.findByText("Shared draft")).closest("article")!);
  const discard = () => area.getByRole("button", { name: t("Discard draft") });
  const confirm = () => area.queryByRole("button", { name: t("Confirm discard draft") });
  fireEvent.click(discard());
  expect(confirm()).toBeTruthy();
  await act(async () => {
    writer.getState().updateIncomingDraft(id, { content: "New revision" });
    await writer.getState().refreshDrafts();
    if (writer !== store) await store.getState().refreshDrafts();
  });
  expect((area.getByRole("textbox", { name: t("Note content") }) as HTMLTextAreaElement).value).toBe("New revision");
  expect(confirm()).toBeNull();
  fireEvent.click(discard());
  expect(records.get(id)?.content).toBe("New revision");
  fireEvent.click(confirm()!);
  await waitFor(() => expect(records.has(id)).toBe(false));
});

it("requires fresh confirmation after closing and reopening the recovery panel", async () => {
  const { store, draft, records } = await fixture();
  const view = render(<NoteDraftRecovery store={store} />);
  const summary = view.container.querySelector("summary")!;
  fireEvent.click(summary);
  fireEvent.click(await view.findByRole("button", { name: t("Discard draft") }));
  expect(view.getByRole("button", { name: t("Confirm discard draft") })).toBeTruthy();
  fireEvent.click(summary);
  await waitFor(() => expect(view.queryByText(t("Confirm discard draft"))).toBeNull());
  fireEvent.click(summary);
  expect(view.getByRole("button", { name: t("Discard draft") })).toBeTruthy();
  expect(records.has(draft.id)).toBe(true);
});

it("rejects a delayed discard event for a revision that is no longer displayed", async () => {
  const { store, draft, records, repository } = await fixture();
  const newer = { ...draft, content: "Keep this", revision: "newer" };
  records.set(draft.id, newer);
  await store.getState().refreshDrafts();
  await store.getState().discardDraft(draft.id, draft.revision);
  expect(repository.remove).not.toHaveBeenCalled();
  expect(store.getState().recoveryDrafts).toEqual([newer]);
  expect(records.get(draft.id)).toEqual(newer);
});

it("keeps a recovery draft available when deleting it fails and allows retry", async () => {
  const { store, draft, repository, records } = await fixture();
  repository.remove.mockRejectedValueOnce(new Error("Storage unavailable"));

  await store.getState().discardDraft(draft.id);
  expect(records.has(draft.id)).toBe(true);
  expect(store.getState().recoveryDrafts).toContainEqual(draft);
  expect(store.getState().recoveryError).toBeTruthy();

  await store.getState().discardDraft(draft.id);
  expect(records.has(draft.id)).toBe(false);
  expect(store.getState().recoveryDrafts).toEqual([]);
});

it.each([
  { id: "another-note" },
  { notebookId: "another-book", previousNotebookIds: ["copy-book"] },
  { content: "truncated" },
])("keeps the editor and recovered draft on a mismatched save %j", async mismatch => {
  const { store, draft, save, records, open } = await fixture();
  await store.getState().recoverDraft(draft.id);
  save.mockImplementationOnce(async (_, __, note) => ({ note: { ...note, version: 2, ...mismatch } }));
  await store.getState().saveEditor();
  expect(store.getState()).toMatchObject({
    dirty: true, saveState: "failed", selectedNote: draft.note, draftContent: draft.content,
  });
  expect(store.getState().editorConflict).toBeTruthy();
  await store.getState().saveIfDirty();
  expect(save).toHaveBeenCalledOnce();
  await store.getState().reloadConflictedNote();
  expect(store.getState().draftContent).toBe("Original");
  expect(records.get(draft.id)?.content).toBe(draft.content);
  const reopened = await open();
  expect(reopened.getState().recoveryDrafts).toContainEqual(draft);
});

it.each([
  { id: "original-note" },
  { id: " " },
  { notebookId: "another-book" },
  { content: "truncated" },
])("retains the attempt and blocks duplicate recovery copies after a mismatched create %j", async mismatch => {
  const { store, draft, records, create, open } = await fixture();
  create.mockResolvedValueOnce({ note: {
    id: "new-note", notebookId: draft.note.notebookId, title: draft.title, content: draft.content, tags: draft.tags,
    ...mismatch,
  } });
  await store.getState().recoverDraft(draft.id, true);
  expect(records.get(draft.id)).toMatchObject({ content: draft.content, saveAttemptNotebookId: draft.note.notebookId });
  expect(store.getState().selectedNote).toBeNull();
  expect(store.getState().error?.message).toBe(t("The save result is uncertain. Check the destination notebook before retrying."));
  const reopened = await open();
  await reopened.getState().recoverDraft(draft.id, true);
  expect(create).toHaveBeenCalledOnce();
});

it("keeps newer typing after a delayed wrong reply and a failed reload until explicit save", async () => {
  const { store, draft, records, save, gateway } = await fixture();
  await store.getState().recoverDraft(draft.id);
  let release!: () => void;
  save.mockImplementationOnce(async (_, __, note) => {
    await new Promise<void>(resolve => { release = resolve; });
    return { note: { ...note, id: "wrong", version: 2 } };
  });
  const first = store.getState().saveEditor();
  const queued = store.getState().saveEditor(true);
  store.getState().setDraft({ content: "New typing while saving" });
  release();
  await Promise.all([first, queued]);
  expect(save).toHaveBeenCalledOnce();
  expect(store.getState().selectedNote).toEqual(draft.note);
  vi.spyOn(gateway, "get").mockRejectedValueOnce(new Error("Offline"));
  await store.getState().reloadConflictedNote();
  await store.getState().saveIfDirty();
  expect(save).toHaveBeenCalledOnce();
  await store.getState().refreshDrafts();
  expect([...records.values()].some(item => item.content === "New typing while saving")).toBe(true);
  await store.getState().saveEditor();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][2]).toMatchObject({ id: draft.note.id, content: "New typing while saving" });
  expect(store.getState()).toMatchObject({ dirty: false, editorConflict: null });
});

it("accepts host newline normalization without dropping Markdown whitespace", async () => {
  const { store, draft, save } = await fixture();
  await store.getState().recoverDraft(draft.id);
  store.getState().setDraft({ content: "line  \r\nnext\r\n" });
  save.mockImplementationOnce(async (_, __, note) => ({ note: { ...note, content: "line  \nnext\n", version: 2 } }));
  await store.getState().saveEditor();
  expect(store.getState()).toMatchObject({ dirty: false, saveState: "saved", editorConflict: null });
});
