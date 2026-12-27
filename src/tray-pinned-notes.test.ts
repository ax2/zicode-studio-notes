import { expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { setupNotesApp } from "./index";
import type { Note } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import { emptyShortcuts, type NoteShortcuts } from "./shortcut-repository";
import { createTrayPinnedNotes } from "./tray-pinned-notes";

const scope = { workspaceId: "local-workspace", sceneId: "programming" };
const notes: Note[] = Array.from({ length: 7 }, (_, index) => ({
  notebookId: `book-${index}`,
  id: index < 2 ? "same-id" : `note-${index}`,
  title: index < 2 ? "Same title" : index === 2 ? "\u0000Control\u0001C0\u0085C1\u009f" : "A".repeat(170),
  content: "Synthetic private body " + index,
  tags: [],
  createdAt: "2026-12-11T08:00:00Z",
  updatedAt: "2026-12-11T08:00:00Z",
}));
const refs = notes.map(({ notebookId, id }) => ({ notebookId, id }));
const find = (notebookId: string, id: string) => {
  const note = notes.find(note => note.notebookId === notebookId && note.id === id);
  if (!note) throw new Error(`Missing fixture note ${notebookId}/${id}`);
  return note;
};

it("reconstructs the latest five title-only tray rows after a hidden start, and removes unpinned rows", async () => {
  setLocale("en");
  let pinned = refs;
  const read = vi.fn(async () => ({ ...emptyShortcuts(), pinned }));
  const get = vi.fn(async (_scene: string, _workspace: string, notebookId: string, id: string) => ({ note: find(notebookId, id) }));
  const send = vi.fn(async (data: unknown) => data);
  const tray = createTrayPinnedNotes({ scope: () => scope, repository: { read, change: vi.fn() }, gateway: { get }, send });
  await tray.refresh();
  expect(read).toHaveBeenCalledWith(JSON.stringify([scope.sceneId, scope.workspaceId]));
  expect(get).toHaveBeenCalledTimes(5);
  expect(send.mock.lastCall?.[0]).toEqual({ ...scope, items: notes.slice(0, 5).map(note => ({
    notebookId: note.notebookId, id: note.id, title: note.id === "note-2" ? "Control C0 C1" : note.title.slice(0, 96),
  })) });
  expect(JSON.stringify(send.mock.calls)).not.toContain("Synthetic private body");
  tray.update(scope, notes);
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  pinned = [refs[1]];
  await tray.refresh();
  expect(send.mock.lastCall?.[0]).toEqual({ ...scope, items: [{ ...refs[1], title: "Same title" }] });
  pinned = [];
  await tray.refresh();
  expect(send.mock.lastCall?.[0]).toEqual({ ...scope, items: [] });
});

it("keeps the desktop entry's title-only refresh and drops a refresh pending at teardown", async () => {
  let release!: (value: NoteShortcuts) => void;
  const saved = { ...emptyShortcuts(), pinned: [refs[1]] };
  const read = vi.fn(async () => saved);
  const get = vi.fn(async () => ({ note: notes[1] }));
  const invoke = vi.fn(async () => ({}));
  const unlisten = vi.fn();
  const app = setupNotesApp({
    gateway: { get } as unknown as NotesGatewayLike,
    getTarget: () => scope,
    enablePinnedNotesTray: () => true,
    shortcutRepository: { read, change: vi.fn() },
    listenToSyncChanges: async () => unlisten,
    invoke,
  })!;
  let pending: Promise<void>;
  try {
    await app.refreshTrayPinnedNotes();
    expect(invoke).toHaveBeenCalledWith("set_desktop_pinned_notes", {
      snapshot: { ...scope, items: [{ ...refs[1], title: "Same title" }] },
    });
    read.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    pending = app.refreshTrayPinnedNotes();
  } finally {
    app.destroy();
  }
  release({ ...saved, pinned: [] });
  await pending;
  expect(invoke).toHaveBeenCalledOnce();
  expect(unlisten).toHaveBeenCalledOnce();
});

it("discards a title response that arrives after changing scopes", async () => {
  let current = scope;
  let release!: (response: { note: Note }) => void;
  const read = vi.fn(async () => ({ ...emptyShortcuts(), pinned: [refs[0]] }));
  const get = vi.fn(() => new Promise<{ note: Note }>(resolve => { release = resolve; }));
  const send = vi.fn(async (data: unknown) => data);
  const tray = createTrayPinnedNotes({ scope: () => current, repository: { read, change: vi.fn() }, gateway: { get }, send });
  const pending = tray.refresh();
  await vi.waitFor(() => expect(get).toHaveBeenCalledOnce());
  current = { ...current, workspaceId: "another-workspace" };
  release({ note: notes[0] });
  await pending;
  expect(send).not.toHaveBeenCalled();
});

it("opens a cold exact pin while the library list is pending and rejects revoked or foreign targets", async () => {
  setLocale("en");
  let pinned = refs.slice(0, 2);
  const read = vi.fn(async () => ({ ...emptyShortcuts(), pinned }));
  const get = vi.fn(async (_scene: string, _workspace: string, notebookId: string, id: string) => ({ note: find(notebookId, id) }));
  const list = vi.fn(() => new Promise<never>(() => {}));
  const gateway = {
    list,
    get,
    knowledge: async () => ({ snapshot: { links: [] } }),
  } as unknown as NotesGatewayLike;
  const notify = vi.fn();
  const store = createNotesStore({ gateway, getTarget: () => scope, notify,
    shortcutRepository: { read, change: vi.fn(async () => ({ ...emptyShortcuts(), pinned })) } });
  const selected = { ...scope, ...refs[1] };
  try {
    expect(store.getState().pinnedReferences).toEqual([]);
    void store.getState().load();
    expect(list).toHaveBeenCalledOnce();
    const opening = store.getState().openWidgetShortcut("pinned", selected);
    await vi.waitFor(() => expect(store.getState().selectedNote).toMatchObject(notes[1]), { timeout: 350 });
    await opening;
    expect(list).toHaveBeenCalledOnce();
    expect(get.mock.calls[0]).toEqual([scope.sceneId, scope.workspaceId, refs[1].notebookId, refs[1].id]);
    await store.getState().openWidgetShortcut("pinned", { ...selected, workspaceId: "other" });
    expect(get.mock.calls.some(([, workspace]) => workspace === "other")).toBe(false);
    pinned = [refs[0]];
    await store.getState().openWidgetShortcut("pinned", selected);
    expect(notify).toHaveBeenCalledWith("This pinned note is no longer available.");
    expect(store.getState().selectedNote).toMatchObject(refs[1]);
  } finally { store.getState().destroy(); }
});

it("respects a pending local pin removal while reading the current workspace's stored pins", async () => {
  setLocale("en");
  let resolveRead!: (value: NoteShortcuts) => void;
  const pending = new Promise<NoteShortcuts>(resolve => { resolveRead = resolve; });
  const read = vi.fn(() => pending);
  const get = vi.fn();
  const notify = vi.fn();
  const store = createNotesStore({
    gateway: { get } as unknown as NotesGatewayLike,
    getTarget: () => scope,
    notify,
    shortcutRepository: { read, change: vi.fn(async () => emptyShortcuts()) },
  });
  try {
    const opening = store.getState().openWidgetShortcut("pinned", { ...scope, ...refs[1] });
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce(), { timeout: 350 });
    const removal = store.getState().clearShortcuts("pinned");
    resolveRead({ ...emptyShortcuts(), pinned: refs.slice(0, 2) });
    await Promise.all([opening, removal]);
    expect(get).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("This pinned note is no longer available.");
  } finally { store.getState().destroy(); }
});

it("keeps the editor selection unchanged and reports when a pinned note's original is gone", async () => {
  setLocale("en");
  const list = vi.fn();
  const get = vi.fn(async () => {
    throw Object.assign(new Error("Note does not exist"), { code: "note_not_found" });
  });
  const store = createNotesStore({
    gateway: { list, get } as unknown as NotesGatewayLike,
    getTarget: () => scope,
    shortcutRepository: {
      read: async () => ({ ...emptyShortcuts(), pinned: [refs[1]] }),
      change: async () => emptyShortcuts(),
    },
  });
  try {
    await store.getState().openWidgetShortcut("pinned", { ...scope, ...refs[1] });
    expect(list).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledExactlyOnceWith(scope.sceneId, scope.workspaceId, refs[1].notebookId, refs[1].id);
    expect(store.getState().selectedNote).toBeNull();
    expect(store.getState().error?.message).toBe("Note does not exist");
  } finally { store.getState().destroy(); }
});

it("abandons an in-flight exact pin when the window switches workspaces", async () => {
  let target = scope;
  let resolveRead!: (value: NoteShortcuts) => void;
  const pending = new Promise<NoteShortcuts>(resolve => { resolveRead = resolve; });
  const read = vi.fn(async () => emptyShortcuts()).mockReturnValueOnce(pending);
  const get = vi.fn();
  const notify = vi.fn();
  const store = createNotesStore({
    gateway: {
      get,
      list: async () => ({ snapshot: { notebooks: [], notes: [], tags: [] } }),
    } as unknown as NotesGatewayLike,
    getTarget: () => target,
    notify,
    shortcutRepository: { read, change: async () => emptyShortcuts() },
  });
  try {
    const opening = store.getState().openWidgetShortcut("pinned", { ...scope, ...refs[1] });
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce(), { timeout: 350 });
    target = { ...scope, workspaceId: "different-workspace" };
    const switching = store.getState().setTarget();
    resolveRead({ ...emptyShortcuts(), pinned: [refs[1]] });
    await Promise.all([opening, switching]);
    expect(get).not.toHaveBeenCalled();
    expect(store.getState().selectedNote).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  } finally { store.getState().destroy(); }
});

it.each([["pinned", 1], ["recent", 0]] as const)("still opens the current %s shortcut without a location", async (kind, index) => {
  const stored = { ...emptyShortcuts(), recent: [refs[0]], pinned: [refs[1]] };
  const list = vi.fn(async () => ({
    snapshot: { notebooks: [{ id: "book-0", title: "One" }, { id: "book-1", title: "Two" }], notes: notes.slice(0, 2), tags: [] },
  }));
  const get = vi.fn(async (_scene: string, _workspace: string, notebookId: string, id: string) => ({ note: find(notebookId, id) }));
  const store = createNotesStore({
    gateway: { list, get } as unknown as NotesGatewayLike,
    getTarget: () => scope,
    shortcutRepository: { read: async () => stored, change: async () => stored },
  });
  try {
    await store.getState().openWidgetShortcut(kind);
    expect(list).toHaveBeenCalledOnce();
    expect(store.getState().selectedNote).toMatchObject(notes[index]);
  } finally { store.getState().destroy(); }
});

function draftTrayStore(save: NotesGatewayLike["save"], list = vi.fn(async () => ({ snapshot: {
  notebooks: refs.slice(0, 2).map(({ notebookId: id }) => ({ id, title: id })),
  notes: notes.slice(0, 2), tags: [],
} }))) {
  const pins = { ...emptyShortcuts(), pinned: refs.slice(0, 2) };
  const store = createNotesStore({
    getTarget: () => scope,
    gateway: {
      list, save,
      get: async (_scene: string, _workspace: string, book: string, id: string) => ({ note: find(book, id) }),
      knowledge: async () => ({ snapshot: { links: [] } }),
    } as unknown as NotesGatewayLike,
    shortcutRepository: { read: async () => pins, change: async () => pins },
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  const state = store.getState;
  const open = (index: number) => state().openWidgetShortcut("pinned", { ...scope, ...refs[index] });
  const edit = (content: string) => {
    state().setDraft({ content });
    state().cancelAutosave();
  };
  return { state, open, edit, list };
}

it.each([false, true])("waits for the write but not its library refresh when opening a tray pin (autosave in progress: %s)", async autosaving => {
  let finishWrite!: () => void;
  let finishList!: () => void;
  const writing = new Promise<void>(resolve => { finishWrite = resolve; });
  const refreshing = new Promise<void>(resolve => { finishList = resolve; });
  const save = vi.fn<NotesGatewayLike["save"]>(async (_scene, _workspace, note) => {
    await writing;
    return { note: { ...note, version: 2 } };
  });
  const { state, open, edit, list } = draftTrayStore(save);
  list.mockImplementationOnce(async () => {
    await refreshing;
    return { snapshot: { notebooks: [{ id: "book-0", title: "Old" }], notes: [notes[0]], tags: [] } };
  });
  try {
    await open(0);
    edit("draft for book zero");
    const autosave = autosaving ? state().saveEditor(true) : undefined;
    const opening = open(1);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][2]).toMatchObject({ ...refs[0], content: "draft for book zero" });
    expect(state().selectedNote).toMatchObject(refs[0]);
    finishWrite();
    await vi.waitFor(() => expect(state().selectedNote).toMatchObject(notes[1]));
    expect(list).toHaveBeenCalledOnce();
    await Promise.all([opening, autosave]);
    finishList();
    await vi.waitFor(() => expect(state().snapshot.notes).toHaveLength(1));
    expect(state()).toMatchObject({ selectedNote: notes[1], draftContent: notes[1].content, dirty: false });
    expect(save).toHaveBeenCalledOnce();
  } finally { finishWrite(); finishList(); state().destroy(); }
});

it.each(["permission_denied", "version_conflict"])("keeps the original draft after a tray save fails with %s", async code => {
  const { state, open, edit } = draftTrayStore(async () => { throw Object.assign(new Error(code), { code }); });
  try {
    await open(0);
    edit("keep this draft");
    await open(1);
    expect(state()).toMatchObject({ selectedNote: notes[0], draftContent: "keep this draft", dirty: true, saveState: "failed" });
    expect(state().editorConflict ?? state().error).toBeTruthy();
  } finally { state().destroy(); }
});

it("retains edits made during the save triggered by a tray click", async () => {
  const { state, open, edit } = draftTrayStore(async (_scene, _workspace, note) => {
    edit("newer draft");
    return { note: { ...note, version: 2 } };
  });
  try {
    await open(0);
    edit("first draft");
    await open(1);
    expect(state()).toMatchObject({ selectedNote: refs[0], draftContent: "newer draft", dirty: true });
  } finally { state().destroy(); }
});
