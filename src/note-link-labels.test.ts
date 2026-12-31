import { expect, it } from "vitest";
import { wikilinkMarkdown } from "./note-links";
import { renderNoteMarkdown } from "./note-markdown";

function read(source: string) {
  const article = document.createElement("article");
  article.innerHTML = renderNoteMarkdown(wikilinkMarkdown(source));
  return article;
}

it.each([
  ["[核对 [[备用站]] **乘车**]", "核对 [[备用站]] 乘车"],
  ["[[备用站]]", "[备用站]"],
  ["[第二站 [西门]]", "第二站 [西门]"],
  ["[第二站 \\[西门\\]]", "第二站 [西门]"],
  ["[看 \x60[对照]\x60 和 [站牌]]", "看 [对照] 和 [站牌]"],
  ["[看 \x60\x60示例 \x60 ]\x60\x60 与 [[别处]]]", "看 示例 \x60 ] 与 [[别处]]"],
])("shows literal brackets in %s and uses only the explicit destination", (label, text) => {
  const article = read(label + "(zicode-note://East) [[West|后续]]");
  const links = [...article.querySelectorAll("a")];
  expect(links.map(a => [a.textContent, a.getAttribute("href")])).toEqual([
    [text, "zicode-note://East"], ["后续", "zicode-note://West"],
  ]);
  if (label.includes("**")) expect(links[0].querySelector("strong")?.textContent).toBe("乘车");
});

it("does not activate a wiki title in the label of an unresolved import or a web link", () => {
  for (const href of [":/" + "a".repeat(32), "missing.md", "https://example.invalid/"]) {
    const article = read("[去 [[错误]] 标签](" + href + ") [[正确]]");
    const notes = [...article.querySelectorAll('a[href^="zicode-note://"]')];
    expect(notes.map(n => n.textContent)).toEqual(["正确"]);
    expect(article.textContent).toContain("去 [[错误]] 标签");
  }
});
