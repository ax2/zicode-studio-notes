import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NoteIconInput } from "../src/NoteIconInput";
import { NotesContent } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function fixture() {
  const change = vi.fn();
  const { container, unmount } = render(<aside>
    <NoteIconInput id="branch" value="📘" notebook onChange={change} />
    <input id="next" />
  </aside>);
  const trigger = container.querySelector<HTMLInputElement>("#branch")!;
  const next = container.querySelector<HTMLInputElement>("#next")!;
  const open = () => {
    fireEvent.click(trigger);
    return document.querySelector<HTMLElement>(".notes-emoji-picker")!;
  };
  return { change, container, trigger, next, open, unmount };
}

it("escapes the clipped notebook tree, follows the anchor and removes listeners", () => {
  const f = fixture();
  const anchor = vi.spyOn(f.trigger, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(850, 700, 110, 36));
  const picker = f.open();
  expect(f.container.contains(picker)).toBe(false);
  expect(f.trigger.getAttribute("aria-controls")).toBe(picker.id);
  vi.spyOn(picker, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 360, 310));
  window.dispatchEvent(new Event("resize"));
  expect(picker.hasAttribute("data-above")).toBe(true);
  expect(parseFloat(picker.style.left)).toBeLessThanOrEqual(window.innerWidth - 360);
  anchor.mockReturnValue(new DOMRect(42, 30, 110, 36));
  f.container.dispatchEvent(new Event("scroll"));
  expect(picker.hasAttribute("data-above")).toBe(false);
  expect(parseFloat(picker.style.left)).toBe(42);
  f.unmount();
  anchor.mockClear();
  window.dispatchEvent(new Event("resize"));
  expect(anchor).not.toHaveBeenCalled();
  expect(picker.isConnected).toBe(false);
});

it("cycles through real tab stops and leaves focus with the clicked field", async () => {
  const f = fixture();
  expect(f.trigger.getAttribute("role")).toBe("combobox");
  const picker = f.open();
  const cell = picker.querySelector<HTMLElement>(".notes-emoji-cell.active")!;
  const first = picker.querySelector<HTMLElement>(".notes-emoji-tab")!;
  await waitFor(() => expect(document.activeElement).toBe(cell));
  expect(fireEvent.keyDown(cell, { key: "Tab" })).toBe(false);
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(cell);
  const focus = vi.spyOn(f.trigger, "focus");
  fireEvent.pointerDown(f.next);
  expect(focus).not.toHaveBeenCalled();
  expect(picker.isConnected).toBe(false);
  expect(f.change).not.toHaveBeenCalled();
  const again = f.open();
  fireEvent.keyDown(again, { key: "Escape" });
  expect(document.activeElement).toBe(f.trigger);
  expect(again.isConnected).toBe(false);
  expect(f.trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(f.trigger, { key: "ArrowDown", isComposing: true });
  expect(f.trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(f.trigger, { key: "ArrowDown" });
  expect(f.trigger.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement?.matches(".notes-emoji-cell")).toBe(true);
});

it("keeps the focused option visible on resize without fighting normal grid scrolling", async () => {
  const f = fixture();
  const picker = f.open();
  const cell = picker.querySelector<HTMLElement>(".notes-emoji-cell.active")!;
  await waitFor(() => expect(document.activeElement).toBe(cell));
  cell.scrollIntoView = vi.fn();
  picker.querySelector(".notes-emoji-grid")!.dispatchEvent(new Event("scroll"));
  expect(cell.scrollIntoView).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("resize"));
  expect(cell.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
});

it("does not keep a picker for a different note after creating a new one", async () => {
  const store = createNotesStore({
    gateway: createGateway(false), isolated: true,
    getTarget: () => ({ sceneId: "programming", workspaceId: "picker" }),
  });
  try {
    await store.getState().load();
    await store.getState().selectNote(store.getState().snapshot.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    fireEvent.click(container.querySelector(".notes-icon-input")!);
    expect(document.querySelector(".notes-emoji-picker")).toBeTruthy();
    await act(() => store.getState().newNote());
    expect(document.querySelector(".notes-emoji-picker")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector(".notes-title-input"));
  } finally { store.getState().destroy(); }
});
