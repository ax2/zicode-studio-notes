import { expect, it } from "vitest";
import { buildHeadingOutline } from "./notesLogic";

function article(titles: string[]) {
  const root = document.createElement("article");
  titles.forEach((title, i) => {
    const h = document.createElement("h" + ((i % 3) + 1));
    h.textContent = title;
    root.appendChild(h);
  });
  return root;
}

it("reserves the actual numbered headings even when they come after a duplicate", () => {
  const titles = ["安全检查", "安全检查", "安全检查-2", "安全检查-3", "安全检查", "安全检查-2"];
  const root = article(titles);
  const first = buildHeadingOutline(root);
  expect(first.map(h => h.id)).toEqual(["安全检查", "安全检查-4", "安全检查-2", "安全检查-3", "安全检查-5", "安全检查-2-2"]
    .map(title => "note-h-" + title));
  expect(first.map(h => h.text)).toEqual(titles);
  expect(Array.from(root.children, h => h.id)).toEqual(first.map(h => h.id));
  expect(buildHeadingOutline(root)).toEqual(first);
});

it("avoids collisions after cleanup, truncation and heading fallback", () => {
  const long = "书".repeat(60);
  const root = article(["?", "！", "heading", "heading-2", "ABC", "a.b.c", "abc-2", long + "甲", long + "乙"]);
  const ids = buildHeadingOutline(root).map(entry => entry.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids[3]).toBe("note-h-heading-2");
  expect(ids[5]).toBe("note-h-abc-3");
  expect(ids[7]).toBe("note-h-" + long);
  expect(ids[8]).toBe("note-h-" + long + "-2");
});
