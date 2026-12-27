import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent, NotesNav } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const scope = { sceneId: "programming", workspaceId: "capture-availability" };

it.each([true, false])("only provides the web capture screen in desktop mode (isolated %s)", async isolated => {
  const gateway = createGateway(false);
  const preview = vi.spyOn(gateway, "capturePreview");
  const save = vi.spyOn(gateway, "capture");
  const store = createNotesStore({
    gateway, isolated, getTarget: () => scope,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  try {
    await store.getState().load();
    const note = store.getState().snapshot.notes[0];
    await store.getState().selectNote(note);
    const before = store.getState().selectedNote;
    // A stale route should not expose a form for an unsupported service.
    store.getState().setMode("capture");
    const view = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
    const form = view.container.querySelector('input[type="url"]');
    if (isolated) {
      expect(form).toBeNull();
      expect(view.container.querySelector(".notes-notebook-capture")).toBeNull();
      expect(view.container.querySelector("article.notes-preview")?.textContent).toContain("独立调试");
    } else {
      expect(form).not.toBeNull();
      expect(view.container.querySelector(".notes-notebook-capture")).not.toBeNull();
    }
    expect(store.getState().selectedNote).toEqual(before);
    expect(preview).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  } finally {
    store.getState().destroy();
  }
});
