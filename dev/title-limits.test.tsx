import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setupNotesApp } from "../src";
import { NotesContent } from "../src/NotesApp";
import { AUTOSAVE_DELAY_MS } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function setup() {
  const gateway = createGateway(false);
  const save = vi.spyOn(gateway, "save");
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => ({ sceneId: "programming", workspaceId: "manual-title" }),
  });
  await store.getState().load();
  await store.getState().newNote();
  return { store, save, original: store.getState().selectedNote! };
}

it.each(["晴".repeat(199) + "🌻", "🌸".repeat(200), "湖".repeat(198) + "e\u0301", "🌹".repeat(196) + "👩🏽‍💻"])(
  "preserves all 200 code points in a manual title %#", async title => {
    const { store, save } = await setup();
    try {
      store.getState().setDraft({ title, content: "完整正文" });
      await store.getState().saveEditor();
      expect(store.getState().selectedNote).toMatchObject({ title, content: "完整正文" });
      expect(save).toHaveBeenCalledOnce();
      expect(store.getState().dirty).toBe(false);
    } finally { store.getState().destroy(); }
  },
);

it("blocks incomplete writes and navigation until an overlong title is corrected", async () => {
  const { store, save, original } = await setup();
  try {
    const long = "🌻".repeat(200) + "晴";
    const { getByRole, container } = render(<NotesContent store={store} />);
    const field = container.querySelector<HTMLInputElement>(".notes-title-input")!;
    fireEvent.change(field, { target: { value: long } });
    fireEvent.change(container.querySelector(".notes-content-input")!, { target: { value: "未保存的正文" } });
    expect(getByRole("alert").textContent).toContain("200");
    await act(() => store.getState().saveEditor());
    await act(() => store.getState().saveEditor(true));
    const other = store.getState().snapshot.notes.find(n => n.id !== original.id)!;
    await act(() => store.getState().selectNote(other));
    expect(save).not.toHaveBeenCalled();
    expect(store.getState()).toMatchObject({
      dirty: true, draftContent: "未保存的正文", draftTitle: long, selectedNote: original,
    });
    expect(getByRole("alert").textContent).toContain("200");
    const corrected = "🌻".repeat(199) + "晴";
    fireEvent.change(field, { target: { value: corrected } });
    expect(field.getAttribute("aria-invalid")).not.toBe("true");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(() => store.getState().saveEditor());
    expect(save).toHaveBeenCalledOnce();
    expect(store.getState()).toMatchObject({
      dirty: false, error: null, selectedNote: { id: original.id, title: corrected, content: "未保存的正文" },
    });
  } finally { store.getState().destroy(); }
});

it("clears a previous save notice as soon as the next edit starts", async () => {
  const clearNotice = vi.fn();
  const notify = vi.fn();
  const app = setupNotesApp({
    gateway: createGateway(false), isolated: true, clearNotice, notify,
    getTarget: () => ({ sceneId: "programming", workspaceId: "save-notice" }),
  })!;
  const active = document.body.dataset.activePlugin;
  document.body.dataset.activePlugin = "com.zicode.notes";
  const mount = document.createElement("div");
  document.body.append(mount);
  try {
    app.renderContent(mount);
    await waitFor(() => expect(mount.querySelector(".notes-editor, .notes-empty-library, .notes-state-panel")).toBeTruthy());
    await app.newNote();
    await waitFor(() => expect(mount.querySelector(".notes-title-input")).toBeTruthy());
    const input = mount.querySelector<HTMLInputElement>(".notes-title-input")!;
    fireEvent.change(input, { target: { value: "春日" } });
    fireEvent.keyDown(input, { key: "s", ctrlKey: true });
    await waitFor(() => expect(notify).toHaveBeenCalled());
    clearNotice.mockClear();
    fireEvent.change(input, { target: { value: "春".repeat(201) } });
    expect(clearNotice).toHaveBeenCalledOnce();
  } finally {
    app.destroy();
    mount.remove();
    if (active === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = active;
  }
});

it("waits for composition to end before saving a corrected Unicode title", async () => {
  const { store, save } = await setup();
  try {
    vi.useFakeTimers();
    const { container } = render(<NotesContent store={store} />);
    const field = container.querySelector<HTMLInputElement>(".notes-title-input")!;
    const title = "🌸".repeat(199) + "春";
    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: "🌸".repeat(199) + "chun" } });
    fireEvent.change(field, { target: { value: title } });
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 50); });
    expect(save).not.toHaveBeenCalled();
    fireEvent.compositionEnd(field);
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 50); });
    expect(save).toHaveBeenCalledOnce();
    expect(store.getState().selectedNote?.title).toBe(title);
  } finally { store.getState().destroy(); }
});
