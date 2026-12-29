import { expect, it } from "vitest";
import { renderNoteMarkdown } from "./note-markdown";

function preview(text: string) {
  const template = document.createElement("template");
  template.innerHTML = renderNoteMarkdown(text);
  return template.content;
}

it("uses exact delimiter lengths and strips only paired padding, preserving whitespace-only spans", () => {
  const page = preview("# Fields \x60\x60  id  \x60\x60 and \x60\x60   \x60\x60\n" +
    "Example \x60\x60\x60x\x60\x60y\x60z\x60\x60\x60 then \x60a\x60\x60b\x60\n" +
    "Escapes \x60\x60A\\B \\* &amp; <tag> \x60\x60");
  expect(Array.from(page.querySelectorAll("code"), node => node.textContent)).toEqual([
    " id ", "   ", "x\x60\x60y\x60z", "a\x60\x60b", "A\\B \\* &amp; <tag> ",
  ]);
  expect(page.querySelector("tag,em")).toBeNull();
});

it("leaves escaped and unpaired runs literal without absorbing later code and links", () => {
  const page = preview("Open \x60\x60 with \x60x\x60 and [link](https://example.invalid/real)\n" +
    "Escaped \\\x60 before \x60\x60a\x60b\x60\x60 after \\\x60 and **bold**");
  expect(Array.from(page.querySelectorAll("p"), node => node.textContent)).toEqual([
    "Open \x60\x60 with x and link", "Escaped \x60 before a\x60b after \x60 and bold",
  ]);
  expect(page.querySelector("a")?.textContent).toBe("link");
  expect(page.querySelector("strong")?.textContent).toBe("bold");
});

it("round trips the preview's own escape characters in prose, code spans and blocks", () => {
  const raw = "\uE022\uE023\uE022\uE022";
  const page = preview(raw + " \x60\x60" + raw + "\x60x\x60\x60\n~~~txt\n" + raw + "\n~~~");
  expect(page.querySelector("p")?.textContent).toBe(raw + " " + raw + "\x60x");
  expect(page.querySelector("pre code")?.textContent).toBe(raw);
});
