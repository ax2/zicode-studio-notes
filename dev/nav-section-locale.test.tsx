import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { NotesContent, NotesNav } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

it("translates all four headings without resetting navigation, shortcuts or an editor selection", async () => {
  const initialLocale = getLocale();
  const target = { sceneId: "programming", workspaceId: "nav-section-locale" };
  const store = createNotesStore({ gateway: createGateway(false), isolated: true, getTarget: () => target });
  const quickKey = "zicode-notes-nav:" + JSON.stringify([target.sceneId, target.workspaceId]) + ":quick-access";
  const previous = localStorage.getItem(quickKey);
  const english = ["Notebooks", "Quick access", "Tags", "Data management"];
  const chinese = ["笔记本", "快速访问", "标签", "数据管理"];
  try {
    setLocale("en");
    localStorage.setItem(quickKey, "closed");
    await store.getState().load();
    const note = store.getState().snapshot.notes[0];
    await store.getState().selectNote(note);
    store.getState().setPreview(false);
    const view = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
    const headings = () => [...view.container.querySelectorAll<HTMLElement>(".notes-nav-section-title")];
    const titles = () => headings().map(el => el.textContent);
    const open = () => headings().map(el => el.closest("details")?.open);
    const editor = view.container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    expect(titles()).toEqual(english);
    expect(open()).toEqual([true, false, false, false]);
    for (const heading of headings()) fireEvent.click(heading);
    expect(localStorage.getItem(quickKey)).toBe("open");
    expect(store.getState().expandedNavSections).toEqual(new Map([
      ["Notebooks", false], [quickKey, true], ["Tags", true], ["Data management", true],
    ]));
    editor.focus();
    editor.setSelectionRange(1, 5, "backward");
    for (const locale of ["zh-CN", "en", "zh-CN"]) {
      act(() => {
        setLocale(locale);
        window.dispatchEvent(new Event("zicode:locale-changed"));
      });
      expect(titles()).toEqual(locale === "en" ? english : chinese);
      expect(open()).toEqual([false, true, true, true]);
      expect(document.activeElement).toBe(editor);
      expect([editor.selectionStart, editor.selectionEnd, editor.selectionDirection]).toEqual([1, 5, "backward"]);
    }
    await act(() => store.getState().openNote(note.notebookId, note.id));
    expect(open()).toEqual([true, true, true, true]);
    expect(store.getState().expandedNavSections.get("Notebooks")).toBe(true);
    fireEvent.click(headings()[1]);
    expect(localStorage.getItem(quickKey)).toBe("closed");
  } finally {
    cleanup();
    store.getState().destroy();
    setLocale(initialLocale);
    if (previous === null) localStorage.removeItem(quickKey);
    else localStorage.setItem(quickKey, previous);
  }
});
