import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { t } from "@zicode/studio-sdk";
import { expect, it, vi } from "vitest";
import { NotesContent } from "../src/NotesApp";
import { NoteDraftRecovery } from "../src/NoteDraftRecovery";
import { draftScope, type NoteDraft } from "../src/draft-repository";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

it.each(["stale", "missing", "moved"])("protects concurrent edits when an offline draft is %s", async (version) => {
  const target = { sceneId: "programming", workspaceId: "offline-editor" };
  const scope = [target.sceneId, target.workspaceId] as const;
  const gateway = createGateway(false);
  const { notebook } = await gateway.createNotebook(...scope, { title: "Fixture" });
  const { note } = await gateway.create(...scope, notebook.id, { title: "Original", content: "Base" });
  const markdown = `[receipt.txt](/attachments/${note.id}/00000000-0000-0000-0000-000000000000.txt)`;
  const draft: NoteDraft = {
    id: "offline", revision: "initial", scope: draftScope(target), updatedAt: note.updatedAt!,
    note: version === "missing" ? { ...note, version: undefined } : note,
    title: note.title, icon: "", tags: [], content: "Local draft",
  };
  const records = new Map<string, NoteDraft>([
    [draft.id, draft],
    ["upload", { ...draft, id: "upload", note, attachmentMarkdown: markdown, content: markdown }],
  ]);
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => target,
    draftRepository: {
      list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
      put: async item => { records.set(item.id, structuredClone(item)); },
      remove: async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); },
    },
  });
  try {
    await store.getState().load();
    const view = render(<><NoteDraftRecovery store={store} /><NotesContent store={store} /></>);
    fireEvent.click(view.container.querySelector("summary")!);
    fireEvent.click(await view.findByRole("button", { name: t("Open recovered draft") }));
    const editor = () => view.getByRole("textbox", { name: t("Note content") }) as HTMLTextAreaElement;
    const save = () => fireEvent.click(view.getByRole("button", { name: t("Save") + " (Ctrl+S)" }));
    const insert = () => fireEvent.click(view.getByRole("button", { name: t("Insert attachment link") }));
    const local = "Offline edits\n\n" + markdown + "\n";
    await waitFor(() => expect(editor().value).toBe(draft.content));
    fireEvent.change(editor(), { target: { value: "Offline edits" } });
    insert();
    expect(editor().value).toBe(local);
    vi.spyOn(gateway, "save").mockRejectedValueOnce(new Error("Offline"));
    save();
    await waitFor(() => expect(store.getState().saveState).toBe("failed"));
    await act(() => store.getState().refreshDrafts());
    expect([...records.values()].some(item => item.content === local)).toBe(true);

    let { note: latest } = await gateway.save(...scope, { ...note, content: "Concurrent edit", tags: ["remote"] });
    if (version === "moved") {
      const { notebook: destination } = await gateway.createNotebook(...scope, { title: "Destination" });
      await gateway.moveNote(...scope, {
        notebookId: note.notebookId, noteId: note.id, expectedVersion: latest.version, targetNotebookId: destination.id,
      });
      latest = (await gateway.get(...scope, destination.id, note.id)).note;
    }
    save();
    const reload = await view.findByRole("button", { name: t("Reload saved version") });
    expect((await gateway.get(...scope, notebook.id, note.id)).note).toEqual(latest);
    expect(editor().value).toBe(local);
    fireEvent.click(reload);
    await waitFor(() => expect(editor().value).toBe(latest.content));
    expect(store.getState().selectedNotebookId).toBe(latest.notebookId);
    if (version === "moved") {
      await waitFor(() => expect(store.getState().snapshot.notes.find(n => n.id === note.id)?.notebookId).toBe(latest.notebookId));
      expect(store.getState().expandedNotebookIds.has(latest.notebookId)).toBe(true);
    }
    expect(records.has("upload")).toBe(true);
    insert();
    insert();
    await waitFor(() => expect(editor().value).toBe(latest.content + "\n\n" + markdown + "\n"));
    save();
    await waitFor(() => expect(store.getState().dirty).toBe(false));
    await act(() => store.getState().refreshDrafts());
    expect((await gateway.get(...scope, latest.notebookId, note.id)).note).toMatchObject({
      content: latest.content + "\n\n" + markdown + "\n", tags: latest.tags,
    });
    expect(records.has("upload")).toBe(false);
    expect([...records.values()].some(item => item.content === local)).toBe(true);
  } finally {
    cleanup();
    store.getState().destroy();
  }
});

it.each(["note", "notebook"])("keeps offline edits and recovers the deleted %s from the editor", async kind => {
  const target = { sceneId: "programming", workspaceId: "deleted-offline" };
  const scope = [target.sceneId, target.workspaceId] as const;
  const gateway = createGateway(false);
  const { notebook } = await gateway.createNotebook(...scope, { title: "Travel" });
  const { note } = await gateway.create(...scope, notebook.id, { title: "Lake", content: "Original", tags: ["lake"] });
  const markdown = `[receipt.txt](/attachments/${note.id}/00000000-0000-0000-0000-000000000000.txt)`;
  const local = "Offline observations\n\n" + markdown;
  const records = new Map<string, NoteDraft>();
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => target,
    draftRepository: {
      list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
      put: async item => { records.set(item.id, structuredClone(item)); },
      remove: async (id, revision) => { if (records.get(id)?.revision === revision) records.delete(id); },
    },
  });
  try {
    await store.getState().load();
    await store.getState().selectNote(note);
    store.getState().setPreview(false);
    const view = render(<NotesContent store={store} />);
    const save = () => fireEvent.click(view.getByRole("button", { name: t("Save") + " (Ctrl+S)" }));
    const keep = () => view.queryByRole("button", { name: t("Keep draft and open trash") });
    fireEvent.change(view.getByRole("textbox", { name: t("Note content") }), { target: { value: local } });
    const writes = vi.spyOn(gateway, "save").mockRejectedValueOnce(new Error("Offline"));
    save();
    await waitFor(() => expect(store.getState().saveState).toBe("failed"));
    expect(keep()).toBeNull();
    if (kind === "note") await gateway.delete(...scope, note);
    else await gateway.deleteNotebook(...scope, notebook.id);
    save();
    await waitFor(() => expect(store.getState().editorConflict).toMatchObject({ code: "note_not_found" }));
    expect(view.queryByText("note_not_found")).toBeNull();
    expect(keep()).toBeTruthy();
    fireEvent.click(keep()!);
    const restore = await view.findByRole("button", { name: t("Restore") });
    expect(writes).toHaveBeenCalledTimes(2);
    expect(store.getState()).toMatchObject({ mode: "trash", dirty: false, selectedNote: null, editorLocked: false });
    expect([...records.values()]).toMatchObject([{ content: local, tags: ["lake"], note: { id: note.id, version: note.version } }]);
    fireEvent.click(restore);
    await waitFor(() => expect(store.getState().trash).toEqual([]));
    await waitFor(() => expect(store.getState().trashBusy).toBe(false));
    expect((await gateway.get(...scope, notebook.id, note.id)).note).toMatchObject({ content: "Original", tags: ["lake"] });
    await act(() => store.getState().refreshDrafts());
    expect(store.getState().recoveryDrafts).toMatchObject([{ content: local }]);
    expect(writes).toHaveBeenCalledTimes(2);
  } finally {
    cleanup();
    store.getState().destroy();
  }
});
