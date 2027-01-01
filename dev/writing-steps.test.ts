import { afterEach, expect, it, vi } from "vitest";
import { renderNoteMarkdown } from "../src/note-markdown";
import { mount } from "../src/visualEngine";
import type { VisualEditor } from "../src/visualTypes";

const root = document.createElement("div");
let editor: VisualEditor;
const stops = "7. North\n12. East\n18. South\n\n3. West\n2. Gate\n1. Road\n";
const route = stops.replace("\n\n", "\n\nReturn\n\n");

async function open(markdown: string) {
  document.body.append(root);
  const changed = vi.fn(), failed = vi.fn();
  editor = await mount(root, markdown, {
    label: "Write", unavailable: "Unavailable", paste: () => "", changed, failed,
  });
  expect(changed).not.toHaveBeenCalled();
  return { changed, failed };
}

afterEach(async () => {
  await editor?.destroy();
  root.replaceChildren();
  root.remove();
});

function preview(text: string) {
  const template = document.createElement("template");
  template.innerHTML = renderNoteMarkdown(text);
  return template.content;
}

function numbers(container: ParentNode) {
  return Array.from(container.querySelectorAll<HTMLOListElement>("ol"), list => {
    let n = list.start;
    return Array.from(list.children, item => {
      if (item.hasAttribute("value")) n = (item as HTMLLIElement).value;
      return n++;
    });
  });
}

it.each([
  [route, [[7, 12, 18], [3, 2, 1]]],
  ["0. Zero\n4. Here\n5. End", [[0, 4, 5]]],
  ["6) Water\n10) Juice\n2) Tea", [[6, 10, 2]]],
  ["1. One\n1. Two\n1. Three", [[1, 2, 3]]],
  ["1. One\n2. Two\n3. Three", [[1, 2, 3]]],
  ["1) One\n1) Two", [[1, 2]]],
] as const)("shows the step labels in both views for %j", async (text, expected) => {
  await open(text);
  expect(numbers(root)).toEqual(expected);
  expect(numbers(preview(text))).toEqual(expected);
});

it.each(["**", "*"])("keeps original numbers while typing through a space in %s marks", async mark => {
  const text = "## Stations\n\n7. North\n12. East\n18. " + mark + "West" + mark + "\n";
  const { changed } = await open(text);
  const node = root.querySelector("li strong, li em")?.firstChild;
  if (!(node instanceof Text)) throw Error("missing mark");
  node.appendData(" ");
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(numbers(root)).toEqual([[7, 12, 18]]);
  node.appendData("Gate");
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  expect(changed.mock.lastCall?.[0]).toBe(text.replace("West", "West Gate"));
});

it("keeps steps through a trailing space while typing the next word", async () => {
  const text = "7. North\n12. East\n    1. Stop\n    8. Next\n18. South\n";
  const { changed, failed } = await open(text);
  const label = root.querySelectorAll("li p")[1].firstChild;
  if (!(label instanceof Text)) throw Error("missing text");
  for (const [i, letter] of [" ", "g", "a", "t", "e"].entries()) {
    label.appendData(letter);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(i + 1));
    expect(changed.mock.lastCall?.[0]).toBe(text.replace("East", "East gate".slice(0, i + 5)));
    expect(numbers(root)).toEqual([[7, 12, 18], [1, 8]]);
  }
  expect(failed).not.toHaveBeenCalled();
});

it.each([
  ["7. North\n12. East\n    continued\n18. South\n", "continued"],
  ["7. North\n12. [East][id]\n18. South\n\n[id]: https://example.invalid/\n", "[East][id]"],
])("keeps the original multiline or linked label while appending after %j", async (text, last) => {
  const { changed } = await open(text);
  const paragraph = root.querySelectorAll("li p")[1];
  paragraph.append(" gate");
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  expect(changed.mock.lastCall?.[0]).toBe(text.replace(last, last + " gate"));
});

it("keeps exact task spelling around headings whose IDs are assigned after parsing", async () => {
  const text = "## Steps\n\n7. [X] North\n12. [ ] East\n18. [ ] South\n\n## Steps\n";
  const { changed } = await open(text);
  root.querySelector<HTMLInputElement>("li input")?.click();
  expect(changed.mock.lastCall?.[0]).toBe(text.replace("[X]", "[ ]"));
});

it("continues automatic numbering over blank lines in both views", async () => {
  const text = "1. One\n\n1. Two\n\n1. Three";
  await open(text);
  expect(numbers(root)).toEqual([[1, 2, 3]]);
  // The SDK renders a separate ol after a blank line.
  expect(numbers(preview(text)).flat()).toEqual([1, 2, 3]);
});

it("counts child lists separately and resumes their parent in the preview", () => {
  const nested = "1. North\n   1. Walk\n   1. Train\n1. East\n1. West";
  expect(numbers(preview(nested)).flat()).toEqual([1, 1, 2, 2, 3]);
});

it("does not add numeric placeholders inside code extracted by the reader", () => {
  const view = preview("7. ~~~txt\n12. sample\n~~~\n\n18. Back\n19. Leave");
  expect(view.querySelector("pre code")?.textContent).toBe("12. sample");
  expect(numbers(view)).toEqual([[18, 19]]);
});

it("preserves numbers in tables, literal escape characters and markers around examples", () => {
  const raw = "\uE02277\uE022";
  const view = preview("7. Month | Cost\n--- | ---\n12. Food | 8\n3. [x] Pay | 2\n\n" +
    "7. " + raw + "\n12. **Stop**\n\n    ~~~\n    2. sample\n    ~~~");
  expect(Array.from(view.querySelectorAll("tr"), row => row.firstChild?.textContent))
    .toEqual(["7. Month", "12. Food", "3. [x] Pay"]);
  expect(numbers(view)).toEqual([[7, 12]]);
  expect(view.querySelector("li")?.textContent).toBe(raw);
  expect(view.querySelector("code")?.textContent?.trim()).toBe("2. sample");
});

it("leaves fenced and escaped examples alone and keeps the actual link", () => {
  const view = preview("~~~\n7. Example\n12. Sample\n~~~\n\n2\\. Not a step\n\n" +
    "7. [Stop](https://example.invalid/)\n12. **Last**");
  expect(numbers(view)).toEqual([[7, 12]]);
  expect(view.querySelector("code")?.textContent).toBe("7. Example\n12. Sample");
  expect(view.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/");
  expect(view.querySelector("strong")?.textContent).toBe("Last");
});

it.each([
  [route, "North", "Gate A"],
  ["7. North\n12. East\n    1. Child\n    9. Last\n18. South\n", "North", "School"],
  ["7. North\n12. East\n    - Small\n    - Large\n18. South\n", "East", "New"],
  ["1. [X] North\n12. East\n15. South\n", "North", "Gate"],
  ["7. North\n12. [Train][trip]\n18. South\n\n[trip]: https://example.invalid/\n", "North", "West"],
  ["1. North\n21. East\n    continue\n31. South\n", "North", "West"],
  ["7. North\n12. East\n\n    ~~~\n    4. sample\n    ~~~\n\n18. South\n", "East", "Door"],
  ["800000001. North\n900000009. East\n2. South\n", "East", "North"],
  ["7. North\n12. North\n18. North\n", "North", "West"],
  ["## 接驳车站\n\n7. 北站\n12. 中站\n18. 南站\n\n## 回程\n\n3. 西口\n2. 东口\n1. 大厅\n", "北站", "北站上车"],
  ["1) North\n4) East\n8) South\n", "North", "East"],
  ["1. North\n1. East\n1. South\n", "North", "West"],
  ["7. [x] North\n12. [ ] East\n18. South\n", "North", "Later"],
  ["3. North\n   1. West\n   9. South\n11. Back\n", "West", "Morning"],
] as const)("preserves marks after changing the text in %j", async (text, before, after) => {
  const { changed, failed } = await open(text);
  const item = Array.from(root.querySelectorAll("li p")).find(node => node.textContent === before);
  const child = item?.firstChild;
  if (!(child instanceof Text)) throw Error("missing text");
  child.replaceData(0, before.length, after);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  expect(failed).not.toHaveBeenCalled();
  expect(changed.mock.lastCall?.[0]).toBe(text.replace(before, after));
});
