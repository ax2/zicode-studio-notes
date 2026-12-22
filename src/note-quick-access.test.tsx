import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesNav } from "./NotesApp";
import type { Note } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import { applyShortcutChange, type NoteShortcuts, type ShortcutRepository } from "./shortcut-repository";

const workspace = "note-quick-access-regression";
const navKey = 'zicode-notes-nav:["programming","' + workspace + '"]:quick-access';
const notes: Note[] = [
  { id: "same-note", notebookId: "alpha", title: "Shared title", content: "Alpha markdown", version: 1, tags: [] },
  { id: "same-note", notebookId: "beta", title: "Shared title", content: "Beta markdown", version: 1, tags: [] },
];
const notebooks = [{ id: "alpha", title: "Alpha archive" }, { id: "beta", title: "Beta archive" }];
const alpha = { id: notes[0].id, notebookId: "alpha" };
const beta = { id: notes[1].id, notebookId: "beta" };
const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  localStorage.removeItem(navKey);
  for (const store of stores.splice(0)) store.getState().destroy();
});

async function fixture() {
  let record: NoteShortcuts = { version: 1, pinned: [alpha], recent: [beta, alpha] };
  let release: (() => void) | undefined;
  let delayed: Promise<void> | undefined;
  const storage: ShortcutRepository = {
    read: async () => structuredClone(record),
    change: vi.fn(async (_key, operation) => {
      record = applyShortcutChange(record, operation);
      return structuredClone(record);
    }),
  };
  const get = vi.fn(async (_scene: string, _workspace: string, notebook: string, id: string) => {
    await delayed;
    const note = notes.find(value => value.notebookId === notebook && value.id === id);
    if (!note) throw Error("missing note");
    return { note };
  });
  const gateway = {
    list: async () => ({ snapshot: { notebooks, notes, tags: [] } }),
    get,
    knowledge: async () => ({ snapshot: { links: [] } }),
  } as unknown as NotesGatewayLike;
  async function open() {
    const store = createNotesStore({ gateway, shortcutRepository: storage,
      getTarget: () => ({ sceneId: "programming", workspaceId: workspace }) });
    stores.push(store);
    await store.getState().load();
    await waitFor(() => expect(store.getState().shortcutsLoading).toBe(false));
    return store;
  }
  return {
    open, get, storage, record: () => record,
    pause: () => { delayed = new Promise<void>(resolve => { release = resolve; }); },
    resume: () => { release?.(); delayed = undefined; },
  };
}

it("opens the matching same-ID note and keeps a focused shortcut mounted during a refresh", async () => {
  const f = await fixture();
  const store = await f.open();
  const view = render(<NotesNav store={store} />);
  fireEvent.click(view.getByText(t("Quick access"), { selector: "summary" }));
  const quick = within(view.getByRole("list", { name: t("Quick access") }));
  const first = quick.getByRole("button", { name: "Shared title · Alpha archive" });
  const second = quick.getByRole("button", { name: "Shared title · Beta archive" });
  expect(quick.getAllByRole("listitem")).toHaveLength(2);
  first.focus();
  fireEvent.click(first);
  await waitFor(() => expect(first.getAttribute("aria-current")).toBe("page"));
  expect(store.getState().selectedNote?.content).toBe("Alpha markdown");
  expect(document.activeElement).toBe(first);

  f.pause();
  let refreshed: Promise<void> | undefined;
  await act(async () => { refreshed = store.getState().refreshShortcuts(); });
  expect(store.getState().shortcutsLoading).toBe(true);
  expect(quick.getByRole("button", { name: "Shared title · Alpha archive" })).toBe(first);
  expect(document.activeElement).toBe(first);
  await act(async () => { f.resume(); await refreshed; });

  fireEvent.click(second);
  await waitFor(() => expect(second.getAttribute("aria-current")).toBe("page"));
  expect(store.getState().selectedNote?.content).toBe("Beta markdown");
  expect(f.get).toHaveBeenCalledWith("programming", workspace, "beta", "same-note");
});

it("keeps unresolved references and only reports a refresh error after the user requests it", async () => {
  const f = await fixture();
  const store = await f.open();
  f.get.mockRejectedValue(Error("unavailable"));
  await act(async () => store.getState().refreshShortcuts());
  const view = render(<NotesNav store={store} />);
  const summary = view.getByText(t("Quick access"), { selector: "summary" });
  const refresh = view.getByRole("button", { name: t("Refresh shortcuts") });
  expect(summary.closest("details")?.open).toBe(false);
  expect(view.queryByText(t("Could not refresh all note shortcuts."))).toBeNull();
  fireEvent.click(refresh);
  await waitFor(() => expect(refresh.getAttribute("data-refresh-failed")).toBe("true"));
  expect(summary.closest("details")?.open).toBe(false);
  expect(f.record().pinned).toEqual([alpha]);
  expect(f.record().recent).toEqual([beta, alpha]);
});

it("unpins without replacing a recent row, keeps pins after reopen, and safely clears only shortcuts", async () => {
  const f = await fixture();
  const store = await f.open();
  const view = render(<NotesNav store={store} />);
  fireEvent.click(view.getByText(t("Quick access"), { selector: "summary" }));
  const quick = within(view.getByRole("list", { name: t("Quick access") }));
  const row = quick.getByRole("button", { name: "Shared title · Alpha archive" });
  const pin = quick.getByRole("button", { name: t("Unpin from quick access") + " · Shared title · Alpha archive" });
  pin.focus();
  fireEvent.click(pin);
  await waitFor(() => expect(pin.getAttribute("aria-pressed")).toBe("false"));
  expect(document.activeElement).toBe(pin);
  expect(quick.getByRole("button", { name: "Shared title · Alpha archive" })).toBe(row);
  const betaPin = quick.getByRole("button", { name: t("Pin to quick access") + " · Shared title · Beta archive" });
  fireEvent.click(betaPin);
  await waitFor(() => expect(f.record().pinned).toEqual([beta]));

  view.unmount();
  const next = await f.open();
  const reopened = render(<NotesNav store={next} />);
  const reopenedSection = reopened.getByText(t("Quick access"), { selector: "summary" });
  expect(reopenedSection.closest("details")?.open).toBe(true);
  const reopenedMenu = within(reopened.getByRole("list", { name: t("Quick access") }));
  expect(reopenedMenu.getByRole("button", { name: t("Unpin from quick access") + " · Shared title · Beta archive" })).toBeTruthy();

  expect(reopened.queryByText(t("Refresh or clear shortcuts"))).toBeNull();
  expect(reopened.getByRole("button", { name: t("Refresh shortcuts") })).toBeTruthy();
  const clear = reopened.getByRole("button", { name: t("Clear recent note shortcuts") + "…" });
  fireEvent.click(clear);
  const cancel = reopened.getByRole("button", { name: t("Cancel") });
  expect(document.activeElement).toBe(cancel);
  fireEvent.keyDown(cancel, { key: "Escape" });
  expect(document.activeElement).toBe(clear);
  expect(f.record().recent).toHaveLength(2);

  fireEvent.click(clear);
  fireEvent.click(reopened.getByRole("button", { name: t("Clear recent list") }));
  await waitFor(() => expect(f.record().recent).toEqual([]));
  expect(f.record().pinned).toEqual([beta]);
  expect(document.activeElement).toBe(reopenedSection);
  fireEvent.click(reopened.getByRole("button", { name: t("Unpin all notes") }));
  const confirmation = within(reopened.getByRole("dialog", { name: t("Unpin all notes") }));
  fireEvent.click(confirmation.getByRole("button", { name: t("Unpin all notes") }));
  await waitFor(() => expect(f.record().pinned).toEqual([]));
  expect(reopened.getByText(t("No note shortcuts yet."))).toBeTruthy();
  expect(next.getState().snapshot.notes).toEqual(notes);
});
