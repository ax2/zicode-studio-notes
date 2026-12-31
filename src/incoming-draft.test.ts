import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { draftScope, type NoteDraft, type NoteDraftRepository } from "./draft-repository";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.getState().destroy();
});
function fixture() {
  const records = new Map<string, NoteDraft>();
  const repository = {
    list: vi.fn<NoteDraftRepository["list"]>(async () => ({ drafts: [...records.values()], unreadable: 0 })),
    put: vi.fn(async (draft: NoteDraft) => {
      records.set(draft.id, structuredClone(draft));
    }),
    remove: vi.fn(async (id: string, revision: string) => {
      if (records.get(id)?.revision === revision) records.delete(id);
    }),
  };
  const create = vi.fn(
    async (
      _scene: string,
      _workspace: string,
      notebookId: string,
      input: { title: string; content: string },
    ) => ({
      note: { id: "saved", notebookId, title: input.title, content: input.content, tags: [] },
    }),
  );
  const gateway = {
    create,
    list: vi.fn(async () => ({
      snapshot: { notebooks: [{ id: "book", title: "Book" }], notes: [], tags: [] },
    })),
  } as unknown as NotesGatewayLike;
  const target = { sceneId: "programming", workspaceId: "workspace" };
  const notify = vi.fn();
  function open() {
    const store = createNotesStore({ gateway, draftRepository: repository, getTarget: () => target, notify });
    stores.push(store);
    store.setState({
      snapshot: { notebooks: [{ id: "book", title: "Book" }], notes: [], tags: [] },
      selectedNotebookId: "book",
    });
    return store;
  }
  return { store: open(), open, records, repository, create, target, notify };
}

async function sharedDraft() {
  const f = fixture();
  await f.store.getState().receiveIncomingDraft({ title: "Report", content: "Base" }, () => true);
  const id = f.store.getState().recoveryDrafts[0].id;
  const peer = f.open();
  await peer.getState().refreshDrafts();
  return { ...f, peer, id };
}

it("applies the external UTF-8 limit only on receipt and preserves the last valid local edit", async () => {
  const { store, records, repository } = fixture();
  const content = "文".repeat(43690) + "ab"; // exactly 128 KiB
  const receive = (body: string) => store.getState().receiveIncomingDraft({ title: "Report", content: body }, () => true);
  await expect(receive(content + "a")).rejects.toThrow("incoming_draft_unavailable");
  expect(repository.put).not.toHaveBeenCalled();
  await receive(content);
  const { id } = store.getState().recoveryDrafts[0];
  const local = "文".repeat(349525); // 1 MiB minus the trailing newline
  store.getState().updateIncomingDraft(id, { content: local });
  expect(store.getState().recoveryError).toBeNull();
  store.getState().updateIncomingDraft(id, { content: local + "a" });
  expect(store.getState().recoveryError).toBeTruthy();
  await store.getState().refreshDrafts();
  expect(records.get(id)?.content === local).toBe(true);
});

it("allows stepwise repair of an oversized local draft without marking a rejected save", async () => {
  const { id, records, open, create } = await sharedDraft();
  const content = "文".repeat(350000);
  records.set(id, { ...records.get(id)!, title: "a".repeat(520), content });
  const store = open();
  await store.getState().refreshDrafts();
  store.getState().updateIncomingDraft(id, { title: "a".repeat(515) });
  expect(store.getState().recoveryDrafts[0].title).toHaveLength(515);
  store.getState().updateIncomingDraft(id, { title: "Fixed" });
  store.getState().updateIncomingDraft(id, { content: content.slice(1) });
  await store.getState().refreshDrafts();
  expect(records.get(id)?.content === content.slice(1)).toBe(true);
  await store.getState().saveIncomingDraft(id, "book");
  expect(create).not.toHaveBeenCalled();
  expect(records.get(id)?.saveAttemptNotebookId).toBeUndefined();
  const reopened = open();
  await reopened.getState().refreshDrafts();
  reopened.getState().updateIncomingDraft(id, { content: "Shorter" });
  await reopened.getState().refreshDrafts();
  await reopened.getState().saveIncomingDraft(id, "book");
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][3]).toMatchObject({ title: "Fixed", content: "Shorter" });
  expect(records.size).toBe(0);
});

it("keeps both incoming edits when two windows write from the same revision", async () => {
  const { store, peer, id, open, records, create, notify } = await sharedDraft();
  store.getState().updateIncomingDraft(id, { content: "First edit" });
  await store.getState().refreshDrafts();
  peer.getState().updateIncomingDraft(id, { title: "Second title" });
  peer.getState().updateIncomingDraft(id, { content: "Second edit" });
  await peer.getState().refreshDrafts();
  expect(records.get(id)).toMatchObject({ title: "Report", content: "First edit" });
  expect(records.size).toBe(2);
  const second = [...records.values()].find(item => item.id !== id)!;
  expect(second).toMatchObject({ incoming: true, title: "Second title", content: "Second edit", note: { id: second.id } });
  expect(notify).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
  const reopened = open();
  await reopened.getState().refreshDrafts();
  expect(reopened.getState().recoveryDrafts).toEqual(expect.arrayContaining([records.get(id), second]));
  await reopened.getState().saveIncomingDraft(second.id, "book");
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][3].content).toBe("Second edit");
  expect([...records.keys()]).toEqual([id]);
});

it("refreshes a clean incoming draft from a peer without forking a later edit", async () => {
  const { store, peer, id, records } = await sharedDraft();
  peer.getState().updateIncomingDraft(id, { title: "Other title" });
  await peer.getState().refreshDrafts();
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryDrafts[0].title).toBe("Other title");
  store.getState().updateIncomingDraft(id, { content: "My text" });
  await store.getState().refreshDrafts();
  expect([...records.values()]).toEqual([expect.objectContaining({ title: "Other title", content: "My text" })]);
});

it("discarding an unsaved local edit never deletes a peer's newer revision", async () => {
  const { store, peer, id, records } = await sharedDraft();
  store.getState().updateIncomingDraft(id, { content: "Keep this" });
  await store.getState().refreshDrafts();
  peer.getState().updateIncomingDraft(id, { content: "Discard this" });
  await peer.getState().discardDraft(id);
  await peer.getState().refreshDrafts();
  expect(records.get(id)?.content).toBe("Keep this");
  expect(peer.getState().recoveryDrafts).toEqual([records.get(id)]);
});

it("retains a stale edit for retry when writing the separate copy fails", async () => {
  const { store, peer, id, records, repository, notify, create } = await sharedDraft();
  store.getState().updateIncomingDraft(id, { content: "Peer text" });
  await store.getState().refreshDrafts();
  repository.put.mockRejectedValueOnce(new Error("Storage unavailable"));
  peer.getState().updateIncomingDraft(id, { content: "Pending text" });
  await peer.getState().refreshDrafts();
  expect(peer.getState().recoveryPending).toBe(true);
  expect(peer.getState().recoveryError).toBeTruthy();
  expect(peer.getState().recoveryDrafts.some(row => row.content === "Pending text")).toBe(true);
  expect(records.get(id)?.content).toBe("Peer text");
  expect(notify).not.toHaveBeenCalled();
  await peer.getState().refreshDrafts();
  expect(peer.getState().recoveryPending).toBe(false);
  expect([...records.values()].map(row => row.content).sort()).toEqual(["Peer text", "Pending text"]);
  expect(create).not.toHaveBeenCalled();
});

it("orders edits made during a pending write without forking the writer's own draft", async () => {
  const { store, id, records, repository, notify } = await sharedDraft();
  let finish!: () => void;
  const started = new Promise<void>(resolve => {
    repository.put.mockImplementationOnce(async draft => {
      await new Promise<void>(done => { finish = done; resolve(); });
      records.set(draft.id, structuredClone(draft));
    });
  });
  store.getState().updateIncomingDraft(id, { content: "First" });
  const first = store.getState().refreshDrafts();
  await started;
  store.getState().updateIncomingDraft(id, { content: "Second" });
  const second = store.getState().refreshDrafts();
  finish();
  await Promise.all([first, second]);
  expect([...records.values()]).toEqual([expect.objectContaining({ id, content: "Second" })]);
  expect(store.getState().recoveryPending).toBe(false);
  expect(notify).not.toHaveBeenCalled();
});

it.each(["retry", "continue typing"])("does not fork after a successful local edit loses its receipt: %s", async action => {
  const { store, id, records, repository, notify } = await sharedDraft();
  repository.put.mockImplementationOnce(async draft => {
    records.set(draft.id, structuredClone(draft));
    throw new Error("Lost receipt");
  });
  store.getState().updateIncomingDraft(id, { content: "Saved before disconnect" });
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryPending).toBe(true);
  const content = action === "retry" ? "Saved before disconnect" : "Typing after disconnect";
  if (action === "continue typing") store.getState().updateIncomingDraft(id, { content });
  await store.getState().refreshDrafts();
  expect([...records.values()]).toEqual([expect.objectContaining({ id, content })]);
  expect(store.getState().recoveryPending).toBe(false);
  expect(notify).not.toHaveBeenCalled();
});

it("does not lose input typed during a slow refresh or while the separate copy is being saved", async () => {
  const { store, peer, id, records, repository } = await sharedDraft();
  store.getState().updateIncomingDraft(id, { content: "Peer text" });
  await store.getState().refreshDrafts();
  let returnList!: () => void;
  const reading = new Promise<void>(start => {
    repository.list.mockImplementationOnce(async () => {
      const drafts = [...records.values()];
      await new Promise<void>(done => { returnList = done; start(); });
      return { drafts, unreadable: 0 };
    });
  });
  const read = peer.getState().refreshDrafts();
  await reading;
  peer.getState().updateIncomingDraft(id, { content: "Local edit" });
  returnList();
  await read;
  expect(peer.getState().recoveryDrafts[0].content).toBe("Local edit");
  let finish!: () => void;
  const writing = new Promise<void>(start => {
    repository.put.mockImplementationOnce(async draft => {
      await new Promise<void>(done => { finish = done; start(); });
      records.set(draft.id, structuredClone(draft));
    });
  });
  const save = peer.getState().refreshDrafts();
  await writing;
  const local = peer.getState().recoveryDrafts.find(item => item.content === "Local edit")!;
  peer.getState().updateIncomingDraft(local.id, { content: "More local edits" });
  finish();
  await save;
  await peer.getState().refreshDrafts();
  expect(records.size).toBe(2);
  expect(records.get(id)?.content).toBe("Peer text");
  expect(records.get(local.id)?.content).toBe("More local edits");
});

it("keeps an edit made after another window already saved the incoming note", async () => {
  const { store, peer, id, records, create } = await sharedDraft();
  await store.getState().saveIncomingDraft(id, "book");
  peer.getState().updateIncomingDraft(id, { content: "Additional edits" });
  await peer.getState().refreshDrafts();
  expect(records.has(id)).toBe(false);
  expect([...records.values()]).toEqual([expect.objectContaining({ content: "Additional edits" })]);
  expect(create).toHaveBeenCalledOnce();
});

it("shows the readable legacy draft with a storage warning when migration cannot finish", async () => {
  const { store, repository, target } = fixture();
  const note = { id: "legacy-note", notebookId: "book", title: "Stored", content: "Saved", tags: [] };
  const draft: NoteDraft = {
    id: "legacy-fallback", revision: "legacy", scope: draftScope(target), updatedAt: "2026-12-04T02:00:00.000Z",
    note, title: "Editing", icon: "", content: "Recoverable unsaved edits", tags: [],
  };
  repository.list.mockResolvedValue({ drafts: [draft], unreadable: 0, migrationPending: true });

  await store.getState().refreshDrafts();

  expect(store.getState().recoveryDrafts).toEqual([draft]);
  expect(store.getState().recoveryError).toBe(t(
    "Local note recovery could not be updated. Keep the editor open or download your draft; retry when storage is available.",
  ));
});

it("retains incoming material separately and creates a note only on explicit save", async () => {
  const { store, records, create } = fixture();
  const note = {
    id: "original",
    notebookId: "book",
    title: "Existing",
    content: "saved",
    tags: [],
  };
  store.setState({
    selectedNote: note,
    draftTitle: "Existing",
    draftContent: "unsaved edits",
    dirty: true,
  });
  store.getState().cancelAutosave();
  await store
    .getState()
    .receiveIncomingDraft({ title: "Report", content: "complete report" }, () => true);
  const incoming = [...records.values()].find((row) => row.incoming);
  expect(incoming?.content).toBe("complete report");
  if (!incoming) throw new Error("Incoming draft was not stored");
  expect(store.getState().draftContent).toBe("unsaved edits");
  expect(store.getState().selectedNote?.id).toBe("original");
  expect(create).not.toHaveBeenCalled();
  await store.getState().recoverDraft(incoming.id);
  expect(store.getState().selectedNote?.id).toBe("original");
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][3].content).toBe("complete report");
  expect(store.getState().draftContent).toBe("unsaved edits");
  expect(store.getState().selectedNote?.id).toBe("original");
});

it("deletes the previous stored revision when an incoming draft is discarded before its edit is saved", async () => {
  const { store, records } = fixture();
  await store.getState().receiveIncomingDraft({ title: "Report", content: "before" }, () => true);
  const draft = [...records.values()][0];
  store.getState().updateIncomingDraft(draft.id, { content: "edited" });

  await store.getState().discardDraft(draft.id);
  await store.getState().refreshDrafts();

  expect(records.has(draft.id)).toBe(false);
  expect(store.getState().recoveryDrafts).toEqual([]);
});

it("retains an unsaved incoming edit when its discard cannot update storage", async () => {
  const { store, records, repository } = fixture();
  await store.getState().receiveIncomingDraft({ title: "Report", content: "before" }, () => true);
  const draft = [...records.values()][0];
  store.getState().updateIncomingDraft(draft.id, { content: "edited" });
  repository.put.mockRejectedValueOnce(new Error("Storage unavailable"));

  await store.getState().discardDraft(draft.id);
  expect(store.getState().recoveryDrafts[0]?.content).toBe("edited");
  expect(store.getState().recoveryPending).toBe(true);
  expect(records.get(draft.id)?.content).toBe("before");

  await store.getState().refreshDrafts();
  expect(records.get(draft.id)?.content).toBe("edited");
  expect(store.getState().recoveryPending).toBe(false);
});
it("edits only the incoming draft and saves the latest revision to the selected notebook", async () => {
  const { store, records, create } = fixture();
  store.setState({ snapshot: { notebooks: [{ id: "book", title: "Book" }, { id: "other", title: "Other" }], notes: [], tags: [] } });
  await store.getState().receiveIncomingDraft({ title: "Report", content: "before" }, () => true);
  const incoming = [...records.values()].find((row) => row.incoming);
  if (!incoming) throw new Error("Draft missing");
  store.getState().updateIncomingDraft(incoming.id, { title: "Edited", content: "edited content" });
  expect(store.getState().recoveryPending).toBe(true);
  await store.getState().saveIncomingDraft(incoming.id, "other");
  expect(create.mock.calls[0][2]).toBe("other");
  expect(create.mock.calls[0][3]).toMatchObject({ title: "Edited", content: "edited content" });
  expect(records.has(incoming.id)).toBe(false);
});
it("retains edited content and does not create a note if draft persistence fails", async () => {
  const { store, records, repository, create } = fixture();
  await store.getState().receiveIncomingDraft({ title: "Report", content: "before" }, () => true);
  const incoming = [...records.values()].find((row) => row.incoming);
  if (!incoming) throw new Error("Draft missing");
  store.getState().updateIncomingDraft(incoming.id, { content: "unsaved change" });
  repository.put.mockRejectedValueOnce(new Error("storage unavailable"));
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(create).not.toHaveBeenCalled();
  expect(store.getState().recoveryDrafts.find((row) => row.id === incoming.id)?.content).toBe("unsaved change");
  expect(store.getState().recoveryPending).toBe(true);
});
it("persists an uncertain save and refuses automatic retry until explicitly acknowledged", async () => {
  const { store, records, create, repository } = fixture();
  await store.getState().receiveIncomingDraft({ title: "Report", content: "content" }, () => true);
  const incoming = [...records.values()].find((row) => row.incoming);
  if (!incoming) throw new Error("Draft missing");
  create.mockRejectedValueOnce(new Error("response lost after write"));
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(records.get(incoming.id)?.saveAttemptNotebookId).toBe("book");
  expect(create).toHaveBeenCalledTimes(1);
  await store.getState().refreshDrafts();
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(create).toHaveBeenCalledTimes(1);
  expect(store.getState().recoveryDrafts.find((row) => row.id === incoming.id)?.content).toBe("content");
  await store.getState().acknowledgeDraftSave(incoming.id);
  expect(records.get(incoming.id)?.saveAttemptNotebookId).toBeUndefined();
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(create).toHaveBeenCalledTimes(2);
  expect(records.has(incoming.id)).toBe(false);
  expect(repository.remove).toHaveBeenCalled();
});
it("does not start the Host write when the attempt marker cannot be stored", async () => {
  const { store, records, repository, create } = fixture();
  await store.getState().receiveIncomingDraft({ title: "Report", content: "content" }, () => true);
  const incoming = [...records.values()].find((row) => row.incoming);
  if (!incoming) throw new Error("Draft missing");
  repository.put.mockRejectedValueOnce(new Error("disk unavailable"));
  await store.getState().saveIncomingDraft(incoming.id, "book");
  expect(create).not.toHaveBeenCalled();
  expect(records.get(incoming.id)?.content).toBe("content");
  expect(records.get(incoming.id)?.saveAttemptNotebookId).toBeUndefined();
});
it("removes only the newly staged draft when source access expires during persistence", async () => {
  const { store, records, create, repository } = fixture();
  let current = true;
  await expect(store.getState().receiveIncomingDraft({ title: "Report", content: "content" }, () => current, async () => {
    current = false;
    throw new Error("permission revoked");
  })).rejects.toThrow();
  expect(records.size).toBe(0);
  expect(repository.remove).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
  expect(store.getState().recoveryDrafts).toHaveLength(0);
});
it("never deletes a newer revision created while the staged draft was being verified", async () => {
  const { store, records, repository } = fixture();
  await expect(store.getState().receiveIncomingDraft({ title: "Report", content: "content" }, () => true, async () => {
    const draft = [...records.values()][0];
    await repository.put({ ...draft, revision: "newer", content: "other view's edit" });
    throw new Error("permission revoked");
  })).rejects.toThrow();
  expect([...records.values()][0]).toMatchObject({ revision: "newer", content: "other view's edit" });
});
it("rejects stale targets and storage failures without creating or replacing a note", async () => {
  const { store, records, repository, create } = fixture();
  await expect(
    store.getState().receiveIncomingDraft({ title: "R", content: "x" }, () => false),
  ).rejects.toThrow();
  expect(repository.put).not.toHaveBeenCalled();
  repository.put.mockRejectedValueOnce(new Error("unavailable"));
  await expect(
    store.getState().receiveIncomingDraft({ title: "R", content: "x" }, () => true),
  ).rejects.toThrow();
  expect(records.size).toBe(0);
  expect(create).not.toHaveBeenCalled();
});
