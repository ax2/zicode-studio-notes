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
