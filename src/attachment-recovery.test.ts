import { waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { draftScope, type NoteDraft, type NoteDraftRepository } from "./draft-repository";
import type { Note } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const firstNote = { id: "note-1", notebookId: "book-1", title: "Original", content: "Original body", tags: [] as string[], updatedAt: "2026-11-25T00:00:00Z", version: 1 };
const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.getState().destroy();
});

it.each(["unique move", "ambiguous move", "unrelated copy", "invalid history"] as const)(
  "only restores an attachment after the Host resolves its note: %s",
  async (move) => {
    const target = { sceneId: "programming", workspaceId: "attachment-relocation" };
    const markdown = "[receipt.txt](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)";
    const moved = {
      ...firstNote, notebookId: "destination", content: "Latest moved note", version: 2,
      previousNotebookIds: [firstNote.notebookId],
    };
    const copy = { ...moved, notebookId: "another-book", content: "Independent conflict copy" };
    const recovered: NoteDraft = {
      id: "late-attachment", revision: "revision", scope: draftScope(target),
      updatedAt: firstNote.updatedAt, note: firstNote, title: firstNote.title,
      icon: "", content: firstNote.content + "\n\n" + markdown + "\n",
      tags: [], attachmentMarkdown: markdown,
    };
    const records = new Map([[recovered.id, recovered]]);
    const get = vi.fn<NotesGatewayLike["get"]>(async (_scene, _workspace, book) => {
      if (book === copy.notebookId) return { note: copy };
      if (book === firstNote.notebookId && move === "ambiguous move") throw Error("reference_ambiguous");
      if (move === "unrelated copy") return { note: { ...moved, previousNotebookIds: ["other"] } };
      if (move === "invalid history") return { note: { ...moved, previousNotebookIds: "book-10" as unknown as string[] } };
      return { note: moved };
    });
    const save = vi.fn<NotesGatewayLike["save"]>(async (_scene, _workspace, note) => ({
      note: { ...note, version: Number(note.version) + 1 },
    }));
    const gateway = {
      get, save,
      list: async () => ({ snapshot: { notebooks: [], notes: [moved, copy], tags: [] } }),
      knowledge: async () => ({ snapshot: { links: [] } }),
    } as unknown as NotesGatewayLike;
    const store = createNotesStore({
      gateway, getTarget: () => target,
      draftRepository: {
        list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
        put: async (draft) => { records.set(draft.id, draft); },
        remove: async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); },
      },
    });
    stores.push(store);
    await store.getState().selectNote(copy);
    await store.getState().refreshDrafts();
    get.mockClear();
    await store.getState().recoverDraft(recovered.id);
    expect(get).toHaveBeenCalledWith(target.sceneId, target.workspaceId, firstNote.notebookId, firstNote.id);

    if (move !== "unique move") {
      expect(store.getState()).toMatchObject({ selectedNote: copy, draftContent: copy.content });
      expect(save).not.toHaveBeenCalled();
      expect(records.get(recovered.id)).toBe(recovered);
      return;
    }
    expect(store.getState()).toMatchObject({
      selectedNote: moved, draftContent: moved.content + "\n\n" + markdown + "\n",
    });
    await store.getState().saveEditor(true);
    await store.getState().refreshDrafts();
    expect(save).toHaveBeenCalledExactlyOnceWith(target.sceneId, target.workspaceId, expect.objectContaining({
      notebookId: moved.notebookId, version: 2, content: moved.content + "\n\n" + markdown + "\n",
    }));
    expect(records.has(recovered.id)).toBe(false);
  },
);

it.each(["move note", "delete note", "delete parent notebook"] as const)(
  "protects an attachment still being added when the user tries to %s",
  async (action) => {
    let saved = firstNote;
    const other = { ...firstNote, notebookId: "other-book", title: "Independent copy" };
    const markdown = "[receipt.txt](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)";
    let finishUpload!: (result: { attachment: { markdown: string } }) => void;
    const uploadAttachment = vi.fn(() => new Promise<{ attachment: { markdown: string } }>((resolve) => {
      finishUpload = resolve;
    }));
    const moveNote = vi.fn(async () => ({}));
    const deleteNote = vi.fn(async () => ({}));
    const deleteNotebook = vi.fn(async () => ({}));
    const gateway = {
      list: async () => ({ snapshot: {
        notebooks: [
          { id: "parent", title: "Parent" },
          { id: saved.notebookId, title: "Original book", parentId: "parent" },
          { id: other.notebookId, title: "Independent book" },
        ],
        notes: [saved, other], tags: [],
      } }),
      get: async (_scene: string, _workspace: string, book: string) => ({ note: book === saved.notebookId ? saved : other }),
      save: async (_scene: string, _workspace: string, note: Note) => {
        saved = { ...note, updatedAt: saved.updatedAt, version: saved.version + 1 };
        return { note: saved };
      },
      knowledge: async () => ({ snapshot: { links: [] } }),
      listTrash: async () => ({ trash: [] }),
      uploadAttachment, moveNote, delete: deleteNote, deleteNotebook,
    } as unknown as NotesGatewayLike;
    const notify = vi.fn();
    const store = createNotesStore({
      gateway, notify, confirmDelete: () => true,
      draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
      getTarget: () => ({ sceneId: "programming", workspaceId: "attachment-fixture" }),
      chooseFile: async () => new File(["synthetic"], "receipt.txt", { type: "text/plain" }),
      fileToBase64: async () => btoa("synthetic"),
    });
    stores.push(store);
    await store.getState().load();
    await store.getState().selectNote(saved);
    const upload = store.getState().attachFile();
    await waitFor(() => expect(uploadAttachment).toHaveBeenCalledTimes(1));
    const mutate = () => {
      switch (action) {
        case "move note": return store.getState().moveNoteTo(saved.notebookId, saved.id, other.notebookId);
        case "delete note": return store.getState().deleteNoteFromList(saved);
        case "delete parent notebook": return store.getState().deleteNotebook("parent");
      }
    };
    await mutate();
    expect(moveNote).not.toHaveBeenCalled();
    expect(deleteNote).not.toHaveBeenCalled();
    expect(deleteNotebook).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalled();

    // A conflict copy can share a note ID but has its own notebook and storage.
    await store.getState().deleteNoteFromList(other);
    expect(deleteNote).toHaveBeenCalledTimes(1);
    finishUpload({ attachment: { markdown } });
    await upload;
    expect(saved.content).toContain(markdown);
    await mutate();
    expect(moveNote.mock.calls.length + deleteNote.mock.calls.length + deleteNotebook.mock.calls.length).toBe(2);
  },
);

it.each([
  ["inline code", "\x60", "\x60"],
  ["nested backticks", "\x60\x60a\x60", "\x60b\x60\x60"],
  ["a quoted code fence", "> ~~~md\n> ", "\n> ~~~"],
])("keeps a recovered attachment when its link is only in %s", async (_, before, after) => {
  let saved = firstNote;
  const other = { ...firstNote, id: "other-note", title: "Other note", content: "Unrelated", version: 1 };
  const markdown = "[receipt.txt](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)";
  const records = new Map<string, NoteDraft>();
  const repository: NoteDraftRepository = {
    list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
    put: async (draft) => { records.set(draft.id, structuredClone(draft)); },
    remove: async (id, revision) => {
      if (records.get(id)?.revision === revision) records.delete(id);
    },
  };
  let finishUpload!: (result: { attachment: { markdown: string } }) => void;
  const uploadAttachment = vi.fn(() => new Promise<{ attachment: { markdown: string } }>((resolve) => {
    finishUpload = resolve;
  }));
  const gateway = {
    list: async () => ({ snapshot: { notebooks: [{ id: firstNote.notebookId, title: "Fixture" }], notes: [saved, other], tags: [] } }),
    knowledge: async () => ({ snapshot: { links: [] } }),
    get: async (_scene: string, _workspace: string, _book: string, id: string) => ({ note: id === saved.id ? saved : other }),
    save: async (_scene: string, _workspace: string, note: Note) => {
      expect(note.id).toBe(saved.id);
      expect(note.version).toBe(saved.version);
      saved = { ...note, updatedAt: saved.updatedAt, version: saved.version + 1 };
      return { note: saved };
    },
    uploadAttachment,
  } as unknown as NotesGatewayLike;
  const mount = () => {
    const store = createNotesStore({
      gateway,
      draftRepository: repository,
      getTarget: () => ({ sceneId: "programming", workspaceId: "isolated-note" }),
      chooseFile: async () => new File(["synthetic"], "receipt.txt", { type: "text/plain" }),
      fileToBase64: async () => btoa("synthetic"),
    });
    stores.push(store);
    return store;
  };
  const store = mount();
  await store.getState().selectNote(saved);
  const upload = store.getState().attachFile();
  await waitFor(() => expect(uploadAttachment).toHaveBeenCalledTimes(1));
  await store.getState().selectNote(other);
  finishUpload({ attachment: { markdown } });
  await upload;
  const [recovered] = store.getState().recoveryDrafts;
  expect(recovered).toMatchObject({ note: { id: saved.id }, attachmentMarkdown: markdown });

  await store.getState().recoverDraft(recovered.id);
  expect(store.getState().draftContent).toContain(markdown);
  store.getState().setDraft({ content: "Edited body without the link" });
  await store.getState().saveEditor();
  await store.getState().refreshDrafts();
  expect(saved.content).toBe("Edited body without the link");
  expect(records.get(recovered.id)?.attachmentMarkdown).toBe(markdown);
  store.getState().destroy();

  const reopened = mount();
  await reopened.getState().selectNote(saved);
  await reopened.getState().refreshDrafts();
  const codeOnly = "Edited body without the link\n\n" + before + markdown + after;
  await reopened.getState().recoverDraft(recovered.id);
  reopened.getState().setDraft({ content: codeOnly });
  await reopened.getState().saveEditor();
  await reopened.getState().refreshDrafts();
  expect(saved.content).toBe(codeOnly);
  expect(records.get(recovered.id)?.attachmentMarkdown).toBe(markdown);

  await reopened.getState().recoverDraft(recovered.id);
  await reopened.getState().recoverDraft(recovered.id);
  expect(reopened.getState().draftContent).toBe(codeOnly + "\n\n" + markdown + "\n");
  const renamed = codeOnly + "\n\n" + markdown.replace("receipt.txt", "Renamed receipt") + "\n";
  reopened.getState().setDraft({ content: renamed });
  await reopened.getState().saveEditor();
  await reopened.getState().refreshDrafts();
  expect(saved.content).toBe(renamed);
  expect(reopened.getState().recoveryDrafts).toHaveLength(0);
  expect(records.has(recovered.id)).toBe(false);
  expect(uploadAttachment).toHaveBeenCalledTimes(1);
});

it.each(["retry", "reopen and retry", "rewrite and reopen", "incomplete receipt"])(
  "keeps an uploaded link when saving the open note fails offline: %s",
  async (action) => {
    let saved = firstNote;
    const markdown = "[receipt.txt](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)";
    const records = new Map<string, NoteDraft>();
    const uploadAttachment = vi.fn(async () => ({ attachment: { markdown } }));
    const save = vi.fn<NotesGatewayLike["save"]>(async (_scene, _workspace, note) => {
      saved = { ...saved, content: note.content, version: saved.version + 1 };
      return { note: saved };
    });
    if (action === "incomplete receipt") save.mockResolvedValueOnce({ note: saved });
    else save.mockRejectedValueOnce(new Error("Offline"));
    const gateway = {
      get: async () => ({ note: saved }), save, uploadAttachment,
      list: async () => ({ snapshot: { notebooks: [], notes: [saved], tags: [] } }),
      knowledge: async () => ({ snapshot: { links: [] } }),
    } as unknown as NotesGatewayLike;
    const open = async () => {
      const store = createNotesStore({
        gateway, getTarget: () => ({ sceneId: "programming", workspaceId: "offline-upload" }),
        fileToBase64: async () => btoa("synthetic"),
        draftRepository: {
          list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
          put: async draft => { records.set(draft.id, structuredClone(draft)); },
          remove: async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); },
        },
      });
      stores.push(store);
      await store.getState().selectNote(saved);
      await store.getState().refreshDrafts();
      return store;
    };
    let store = await open();
    await store.getState().attachFile(new File(["synthetic"], "receipt.txt"));
    expect(store.getState()).toMatchObject({ dirty: true, saveState: "failed" });
    expect(saved.content).toBe(firstNote.content);
    if (action === "incomplete receipt") {
      expect(store.getState().recoveryDrafts.some(item => item.attachmentMarkdown === markdown)).toBe(true);
      await store.getState().saveIfDirty();
      expect(save).toHaveBeenCalledOnce();
    }
    if (action === "reopen and retry") {
      store.getState().destroy();
      store = await open();
      const draft = store.getState().recoveryDrafts.find(item => !item.attachmentMarkdown);
      expect(draft).toBeDefined();
      await store.getState().recoverDraft(draft!.id);
    }
    if (action === "rewrite and reopen") {
      store.getState().setDraft({ content: "Rewritten offline" });
      await store.getState().saveEditor();
      await store.getState().refreshDrafts();
      store.getState().destroy();
      store = await open();
      const link = store.getState().recoveryDrafts.find(item => item.attachmentMarkdown === markdown);
      expect(link).toBeDefined();
      await store.getState().recoverDraft(link!.id);
    }
    const base = saved.content;
    await store.getState().saveEditor();
    await store.getState().refreshDrafts();
    expect(saved.content).toBe(base + "\n\n" + markdown + "\n");
    expect(records.size).toBe(0);
    expect(uploadAttachment).toHaveBeenCalledOnce();
  },
);

it("reports failed durable recovery of a late attachment and permits retry", async () => {
  const other = { ...firstNote, id: "other-note", title: "Other" };
  const markdown = "[receipt.txt](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)";
  const records = new Map<string, NoteDraft>();
  let fail = true;
  const repository: NoteDraftRepository = {
    list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
    put: async (draft) => {
      if (fail && draft.attachmentMarkdown) throw new Error("Synthetic disk failure");
      records.set(draft.id, structuredClone(draft));
    },
    remove: async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); },
  };
  let finishUpload!: (result: { attachment: { markdown: string } }) => void;
  const uploadAttachment = vi.fn(() => new Promise<{ attachment: { markdown: string } }>((resolve) => { finishUpload = resolve; }));
  const gateway = {
    list: async () => ({ snapshot: { notebooks: [{ id: firstNote.notebookId, title: "Book" }], notes: [firstNote, other], tags: [] } }),
    knowledge: async () => ({ snapshot: { links: [] } }),
    get: async (_scene: string, _workspace: string, _book: string, id: string) => ({ note: id === firstNote.id ? firstNote : other }),
    uploadAttachment,
  } as unknown as NotesGatewayLike;
  const notify = vi.fn();
  const makeStore = () => createNotesStore({
    gateway, notify, draftRepository: repository,
    getTarget: () => ({ sceneId: "programming", workspaceId: "isolated-disk-failure" }),
    chooseFile: async () => new File(["synthetic"], "receipt.txt", { type: "text/plain" }),
    fileToBase64: async () => btoa("synthetic"),
  });
  const store = makeStore(); stores.push(store);
  await store.getState().selectNote(firstNote);
  const upload = store.getState().attachFile();
  await waitFor(() => expect(uploadAttachment).toHaveBeenCalledOnce());
  await store.getState().selectNote(other);
  finishUpload({ attachment: { markdown } });
  await upload;
  expect(records.size).toBe(0);
  expect(store.getState().recoveryPending).toBe(true);
  expect(store.getState().recoveryError).toBeTruthy();
  expect(notify).not.toHaveBeenCalled();

  fail = false;
  await store.getState().refreshDrafts();
  expect(store.getState().recoveryPending).toBe(false);
  const reopened = makeStore(); stores.push(reopened);
  await reopened.getState().refreshDrafts();
  expect(reopened.getState().recoveryDrafts).toEqual([expect.objectContaining({ attachmentMarkdown: markdown })]);
});
