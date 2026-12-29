import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { wikilinkMarkdown } from "./note-links";

it.each(["~~~markdown", "- ~~~markdown", "1. \x60\x60\x60markdown"])(
  "keeps CRLF examples literal and resolves the next wikilink after %s", open => {
    const fence = open.includes("~") ? "~~~" : "\x60\x60\x60";
    const code = [open, "   [[示例]]", "   " + fence].join("\r\n");
    const result = wikilinkMarkdown(code + "\r\n[[Go]]");
    expect(result).toBe(code + "\r\n[Go](zicode-note://Go)");
    const page = document.createElement("article");
    page.innerHTML = renderMarkdown(result);
    expect(page.querySelector("pre code")?.textContent).toContain("[[示例]]");
    expect(page.querySelector("a")?.textContent).toBe("Go");
  },
);

it("keeps apparent inline images, emphasis, and URL samples inert in a quote", () => {
  const example = "![图片](https://example.invalid/demo.png) **a** [说明](zicode-note://Demo)";
  const page = document.createElement("article");
  page.innerHTML = renderMarkdown(wikilinkMarkdown(["> ~~~", "> " + example, "> ~~~"].join("\n")));
  expect(page.textContent).toContain(example);
  expect(page.querySelector("a, img, strong")).toBeNull();
});

it("keeps quoted examples literal in the reader without disabling regular quoted links", () => {
  const input = ["> ~~~markdown", "> [示例](station.md) [[站台]]", "> ~~~", "",
    "> [车票](zicode-note://Ticket)", "", "[[Go]]"].join("\n");
  const page = document.createElement("article");
  page.innerHTML = renderMarkdown(wikilinkMarkdown(input));
  expect(page.querySelector("blockquote")?.textContent).toContain("[示例](station.md) [[站台]]");
  expect(Array.from(page.querySelectorAll("a"), a => a.textContent)).toEqual(["车票", "Go"]);
});
