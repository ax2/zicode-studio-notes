import { afterEach, expect, it, vi } from "vitest";
import { renderNoteMarkdown } from "../src/note-markdown";
import { mount } from "../src/visualEngine";
import type { VisualEditor } from "../src/visualTypes";

const root = document.createElement("div");
let editor: VisualEditor;

async function open(markdown: string) {
  document.body.append(root);
  const changed = vi.fn(), failed = vi.fn();
  editor = await mount(root, markdown, {
    label: "Writing", unavailable: "Image unavailable", paste: () => "", changed, failed,
  });
  expect(changed).not.toHaveBeenCalled();
  return { changed, failed };
}

const tasks = () => Array.from(root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
const states = () => tasks().map(box => box.checked);

afterEach(async () => {
  await editor?.destroy();
  root.replaceChildren();
  root.remove();
});

it("shows the actual tasks including nested items and leaves ordinary lists and code alone", async () => {
  const { changed } = await open("- [x] **Booked**\n- Plan\n  - [ ] Tickets\n  - [x] Room\n\n" +
    "1. Route\n2. Stop\n\n    `[x] example`\n\n```\n- [ ] sample\n```");
  expect(states()).toEqual([true, false, true]);
  expect(tasks().map(task => task.getAttribute("aria-label"))).toEqual(["Booked", "Tickets", "Room"]);
  expect(root.querySelector("ol input, pre input, code input")).toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it("changes only the intended state and keeps focus and wiki targets", async () => {
  const link = "[[车站*地图*|集合地点]]";
  const { changed, failed } = await open("- [ ] See " + link + "\n- [x] Seat\n- [ ] Gate\n");
  const [first, second] = tasks();
  first.focus();
  first.click();
  expect(document.activeElement).toBe(first);
  expect(states()).toEqual([true, true, false]);
  expect(changed).toHaveBeenLastCalledWith("- [x] See " + link + "\n- [x] Seat\n- [ ] Gate\n");
  second.click();
  expect(states()).toEqual([true, false, false]);
  expect(changed).toHaveBeenLastCalledWith("- [x] See " + link + "\n- [ ] Seat\n- [ ] Gate\n");
  expect(changed).toHaveBeenCalledTimes(2);
  expect(failed).not.toHaveBeenCalled();
});

it("names tasks containing only a wiki link or an image, also after toggling or locking", async () => {
  await open("- [ ] [[Map|West]]\n- [x] ![Station](site.png)\n- [ ] See [[Gate]]");
  const names = () => tasks().map(box => box.getAttribute("aria-label"));
  const labels = ["[[Map|West]]", "▧ Station", "See [[Gate]]"];
  expect(names()).toEqual(labels);
  tasks()[1].click();
  editor.update(true, "Writing");
  expect(names()).toEqual(labels);
  editor.update(false, "Writing");
  expect(names()).toEqual(labels);
  expect(root.querySelector("img[src]")).toBeNull();
});

it("uses editor undo and redo while focused on a checkbox", async () => {
  const { changed } = await open("- [x] Book\n- [ ] Print\n");
  const key = (key: string, options: KeyboardEventInit = {}) =>
    tasks()[1].dispatchEvent(new KeyboardEvent("keydown", {
      key, ctrlKey: true, bubbles: true, cancelable: true, ...options,
    }));
  tasks()[1].focus();
  tasks()[1].click();
  expect(states()).toEqual([true, true]);
  expect(key("z", { isComposing: true })).toBe(true);
  expect(key("z", { altKey: true })).toBe(true);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(key("z")).toBe(false);
  expect(states()).toEqual([true, false]);
  expect(document.activeElement).toBe(tasks()[1]);
  expect(key("y")).toBe(false);
  expect(states()).toEqual([true, true]);
  expect(key("z")).toBe(false);
  expect(key("Z", { shiftKey: true })).toBe(false);
  expect(states()).toEqual([true, true]);
  expect(document.activeElement).toBe(tasks()[1]);
  expect(changed).toHaveBeenCalledTimes(5);
});

it.each([
  ["7. [ ] North\n12. [x] Middle\n18. [ ] Last", 0, "7. [ ]"],
  ["- [x] Parent\n  - [ ] Child\n  - [X] Other  \n    Continue\n", 1, "  - [ ]"],
  ["\x60\x60\x60\n- [ ] Sample\n\x60\x60\x60\n\n> + [ ] Leave\n> + [X] Stay\n", 0, "> + [ ]"],
  ["- [x] [[Map]]\r\n- [ ] Print  \r\n  copy\r\n", 1, "- [ ]"],
  ["1) [ ] Wait\n4) [ ] Wait\n8) [X] Wait\n", 1, "4) [ ]"],
] as const)("only replaces the checked character in %j", async (source, index, marker) => {
  const { changed } = await open(source);
  tasks()[index].click();
  expect(changed).toHaveBeenLastCalledWith(source.replace(marker, marker.replace("[ ]", "[x]")));
  tasks()[index].click();
  expect(changed).toHaveBeenLastCalledWith(source);
});

it("restores an uppercase marker and reference spelling on undo", async () => {
  const source = "* [X] [Ticket][ref]\n* [x] Other\n\n[ref]: https://example.invalid/\n";
  const { changed } = await open(source);
  tasks()[0].focus();
  tasks()[0].click();
  expect(changed).toHaveBeenLastCalledWith(source.replace("[X]", "[ ]"));
  tasks()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
  expect(changed).toHaveBeenLastCalledWith(source);
});

it("preserves the original spelling over a sequence of changes and undos", async () => {
  const text = "7. [X] Set\n12. [ ] Pack\n18. [ ] Go\n";
  const { changed } = await open(text);
  for (const task of tasks()) task.click();
  expect(changed).toHaveBeenLastCalledWith("7. [ ] Set\n12. [x] Pack\n18. [x] Go\n");
  for (let n = 0; n < 3; n++) {
    const last = tasks()[2];
    last.focus();
    last.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
  }
  expect(changed).toHaveBeenLastCalledWith(text);
});

it("uses authored numbers for ordered tasks in writing and preview, never for fenced samples", async () => {
  const source = "7. [x] North\n12. [ ] Middle\n18. [ ] Last\n\n" +
    "\x60\x60\x60\n5. [x] Example\n\x60\x60\x60\n\n2) [ ] Again\n\n1. One\n2. Two\n";
  const { changed } = await open(source);
  const order = () => tasks().map(box => box.closest("li")?.value);
  expect(order()).toEqual([7, 12, 18, 2]);
  tasks()[1].click();
  expect(order()).toEqual([7, 12, 18, 2]);
  const saved = changed.mock.lastCall?.[0];
  expect(saved).toBe(source.replace("12. [ ]", "12. [x]"));
  const preview = document.createElement("template");
  preview.innerHTML = renderNoteMarkdown(saved);
  const items = Array.from(preview.content.querySelectorAll("li.task-list-item"));
  expect(items.map(item => item.textContent?.trim())).toEqual(["7. North", "12. Middle", "18. Last", "2) Again"]);
  expect(items.map(item => item.querySelector("input:disabled")?.hasAttribute("checked"))).toEqual([true, true, false, false]);
  expect(preview.content.querySelector("pre code")?.textContent).toBe("5. [x] Example");
  expect(Array.from(preview.content.querySelectorAll("ol li"), li => li.textContent)).toEqual(["One", "Two"]);
});

it("recognizes ordered tasks without code, keeping the link and original number", () => {
  const preview = document.createElement("template");
  preview.innerHTML = renderNoteMarkdown(
    "7. [X] [Book](https://example.invalid/)\n12. [ ] Collect\n18. [ ] Depart\n\n    34. [x] Example",
  );
  const items = preview.content.querySelectorAll("li.task-list-item");
  expect(Array.from(items, li => li.textContent?.trim())).toEqual(["7. Book", "12. Collect", "18. Depart"]);
  expect(items[0].querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/");
  expect(preview.content.querySelectorAll("input:checked")).toHaveLength(1);
});

it("leaves locked tasks untouched, then accepts a change when editing resumes", async () => {
  const { changed } = await open("- [ ] Wait");
  editor.update(true, "Writing");
  expect(tasks()[0].disabled).toBe(true);
  tasks()[0].click();
  expect(states()).toEqual([false]);
  expect(changed).not.toHaveBeenCalled();
  editor.update(false, "Writing");
  expect(tasks()[0].disabled).toBe(false);
  tasks()[0].click();
  expect(states()).toEqual([true]);
  expect(changed).toHaveBeenCalledTimes(1);
});
