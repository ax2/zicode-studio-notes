import { expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

it.each(["save", "autosave", "duplicate"])("preserves existing tag boundaries on %s", async action => {
  const gateway = createGateway(false);
  const scope = ["programming", "editor-tags"] as const;
  const { notebook } = await gateway.createNotebook(...scope, { title: "示例" });
  const tags = ["one,two", "#project", "中文"];
  const { note } = await gateway.create(...scope, notebook.id, { title: "Original", content: "Base", tags });
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => ({ sceneId: scope[0], workspaceId: scope[1] }),
  });
  try {
    await store.getState().load();
    await store.getState().selectNote(note);
    if (action === "duplicate") {
      await store.getState().duplicateNote();
      expect(store.getState().selectedNote?.id).not.toBe(note.id);
    } else {
      vi.useFakeTimers();
      store.getState().setDraft({ content: "Body only" });
      if (action === "autosave") await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      else await store.getState().saveEditor();
      expect(store.getState().dirty).toBe(false);
    }
    const selected = store.getState().selectedNote!;
    const saved = (await gateway.get(...scope, notebook.id, selected.id)).note;
    expect(saved.content).toBe(action === "duplicate" ? "Base" : "Body only");
    expect(saved.tags).toEqual(tags);
    for (const tag of tags) {
      const { snapshot } = await gateway.list(...scope, { tag });
      expect(snapshot?.notes.map(row => row.id)).toContain(selected.id);
    }
    expect((await gateway.list(...scope, { tag: "one" })).snapshot?.notes).toHaveLength(0);
  } finally {
    store.getState().destroy();
    vi.useRealTimers();
  }
});
