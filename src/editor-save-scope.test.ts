import { waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import type { Note } from "./notesLogic";

it("lets another workspace open and save while the first save remains pending", async () => {
  let target = { sceneId: "writing", workspaceId: "a" };
  const note = (content: string): Note => ({ id: "note", notebookId: "book", title: "Note", content, tags: [], version: 1 });
  const saved = new Map([["a", note("A original")], ["b", note("B original")]]);
  const getSaved = (workspace: string) => {
    const current = saved.get(workspace);
    if (!current) throw Error("missing fixture note");
    return current;
  };
  let finishA!: () => void;
  const save = vi.fn<NotesGatewayLike["save"]>(async (_scene, workspace, value) => {
    if (workspace === "a") await new Promise<void>(resolve => { finishA = resolve; });
    const next = { ...value, version: 2 };
    saved.set(workspace, next);
    return { note: structuredClone(next) };
  });
  const gateway = {
    list: async (_scene: string, workspace: string) => ({ snapshot: { notebooks: [{ id: "book", title: "Book" }], notes: [structuredClone(saved.get(workspace))], tags: [] } }),
    get: async (_scene: string, workspace: string) => ({ note: structuredClone(saved.get(workspace)) }),
    knowledge: async () => ({ snapshot: { links: [] } }), save,
  } as unknown as NotesGatewayLike;
  const store = createNotesStore({ gateway, getTarget: () => target, draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} } });
  let first: Promise<void> | undefined;
  try {
    await store.getState().load();
    await store.getState().selectNote(getSaved("a"));
    store.getState().setDraft({ content: "A edited" });
    store.getState().cancelAutosave();
    first = store.getState().saveEditor(true);
    await waitFor(() => expect(finishA).toBeTypeOf("function"));
    target = { sceneId: "writing", workspaceId: "b" };
    await store.getState().setTarget();
    const openB = store.getState().selectNote(getSaved("b"));
    await waitFor(() => expect(store.getState().draftContent).toBe("B original"), { timeout: 500 });
    await openB;
    store.getState().setDraft({ content: "B edited" });
    store.getState().cancelAutosave();
    await store.getState().saveEditor(true);
    expect(saved.get("b")?.content).toBe("B edited");
    expect(store.getState().selectedNote?.content).toBe("B edited");
    target = { sceneId: "writing", workspaceId: "a" };
    await store.getState().setTarget();
    let openedA = false;
    const openA = store.getState().selectNote(getSaved("a")).then(() => { openedA = true; });
    await Promise.resolve();
    expect(openedA).toBe(false);
    finishA();
    await first;
    await openA;
    expect(store.getState().selectedNote?.content).toBe("A edited");
    expect(saved.get("b")?.content).toBe("B edited");
  } finally {
    finishA?.();
    await first;
    store.getState().destroy();
  }
});
it("does not apply an earlier workspace save receipt to the current editor", async () => {
  let target = { sceneId: "writing", workspaceId: "a" };
  const note = (content: string): Note => ({ id: "note", notebookId: "book", title: "Note", content, tags: [], version: 1 });
  let finishA!: (response: { note: Note }) => void;
  const originalA = note("A original");
  const originalB = note("B original");
  const save = vi.fn<NotesGatewayLike["save"]>(() => new Promise(resolve => { finishA = resolve; }));
  const gateway = {
    list: async (_scene: string, workspace: string) => ({ snapshot: { notebooks: [{ id: "book", title: "Book" }], notes: [workspace === "a" ? originalA : originalB], tags: [] } }),
    get: async (_scene: string, workspace: string) => ({ note: workspace === "a" ? originalA : originalB }),
    knowledge: async () => ({ snapshot: { links: [] } }), save,
  } as unknown as NotesGatewayLike;
  const store = createNotesStore({ gateway, getTarget: () => target, draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} } });
  let first: Promise<void> | undefined;
  try {
    await store.getState().selectNote(originalA);
    store.getState().setDraft({ content: "A edited" });
    store.getState().cancelAutosave();
    first = store.getState().saveEditor(true);
    await waitFor(() => expect(finishA).toBeTypeOf("function"));
    target = { sceneId: "writing", workspaceId: "b" };
    await store.getState().setTarget();
    const openB = store.getState().selectNote(originalB);
    await waitFor(() => expect(store.getState().draftContent).toBe("B original"), { timeout: 500 });
    await openB;
    store.getState().setDraft({ content: "B unsaved" });
    store.getState().cancelAutosave();
    finishA({ note: { ...originalA, content: "A edited", version: 2 } });
    await first;
    expect(store.getState().selectedNote).toEqual(originalB);
    expect(store.getState().draftContent).toBe("B unsaved");
    expect(store.getState().dirty).toBe(true);
  } finally {
    finishA?.({ note: originalA });
    await first;
    store.getState().destroy();
  }
});