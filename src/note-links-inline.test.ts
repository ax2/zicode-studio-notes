import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { wikilinkMarkdown } from "./note-links";

const tick = "\x60", pair = tick.repeat(2);
const demo = "[[Example|Not a link]]";
const link = "[[East|Gate]]";
const converted = "[Gate](zicode-note://East)";

function preview(source: string) {
  const article = document.createElement("article");
  article.innerHTML = renderMarkdown(wikilinkMarkdown(source));
  return article;
}

it.each([
  "Literal " + tick + " then ",
  "A pair " + pair + " before ",
  "One " + tick + " then another line\r\n",
  "Use " + pair + " and " + tick + demo + tick + " before ",
  "Path " + tick + "C:\\Travel\\" + tick + " then ",
  "Path " + pair + "D:\\Path with spaces\\" + pair + " and ",
  "Code " + pair + " " + tick + demo + tick + " \\" + pair + " ",
  "Example " + pair + demo + "\r\nC:\\Travel\\" + pair + "\r\n",
  "Escaped \\" + tick + " and " + tick + demo + tick + " then ",
  "Slash \\\\" + tick + demo + tick + " and ",
  "Before " + tick + "[[incomplete" + tick + " ",
])("keeps the example and replaces only the real wiki link after prefix %#", prefix => {
  expect(wikilinkMarkdown(prefix + link)).toBe(prefix + converted);
});

it("opens the entry after a Windows path without changing the visible code", () => {
  const page = preview("Use " + tick + "C:\\Travel\\" + tick + " and [[东门|取票]]");
  expect(page.querySelector("code")?.textContent).toBe("C:\\Travel\\");
  expect(page.querySelector("a")?.textContent).toBe("取票");
  expect(page.querySelector("a")?.getAttribute("href")).toBe("zicode-note://" + encodeURIComponent("东门"));
});

it.each(["\n", "\r\n"])("preserves sample links across lines and resumes at the closer in case %#", eol => {
  const code = ["Use " + pair + demo, "    " + pair + " " + demo, "\t" + demo,
    "> " + pair + " " + demo, demo + "\\" + pair].join(eol);
  expect(wikilinkMarkdown(link + " " + code + " " + link)).toBe(converted + " " + code + " " + converted);
});

it.each(["\n\n", "\r\n   \r\n", "\n~~~\n" + demo + "\n~~~\n", "\n- ~~~\n  " + demo + "\n  ~~~\n"])(
  "prevents a closer beyond a paragraph or fence from disabling real links in case %#", boundary => {
    const source = "Before " + tick + link + boundary + "After " + tick + link;
    expect(wikilinkMarkdown(source)).toBe("Before " + tick + converted + boundary + "After " + tick + converted);
  },
);

it("keeps links in escaped text, indented code and fenced quote examples inactive", () => {
  const source = ["\\" + demo, "    " + demo, "\t" + demo, "> ~~~", "> " + demo, "> ~~~",
    "Literal " + tick + " then " + link].join("\r\n");
  const page = preview(source);
  expect(Array.from(page.querySelectorAll("a"), a => a.textContent)).toEqual(["Gate"]);
  expect(page.textContent).toContain(demo);
});

it("does not consume the next opener when an example ends with a backslash", () => {
  const code = tick + "C:\\Travel\\" + tick;
  const snippet = tick + demo + tick;
  expect(wikilinkMarkdown(code + " " + link + " " + snippet + " " + link))
    .toBe(code + " " + converted + " " + snippet + " " + converted);
});

it("keeps real links after many different unpaired runs without treating them as a fence", () => {
  const prefix = Array.from({ length: 900 }, (_, i) => "x " + tick.repeat(i + 1) + " ").join("");
  expect(wikilinkMarkdown(prefix + link) === prefix + converted).toBe(true);
});

it("preserves the destinations of multiple title links after a literal backtick", () => {
  const page = preview("In prose " + tick + " see [[Unknown]], [[East|Gate]] and [[East]]");
  expect(Array.from(page.querySelectorAll("a"), a => a.getAttribute("href")))
    .toEqual(["zicode-note://Unknown", "zicode-note://East", "zicode-note://East"]);
});

it("keeps a single left bracket in an existing title or alias", () => {
  const page = preview("[[East[2|Gate[2]] and [[West]]");
  expect(Array.from(page.querySelectorAll("a"), a => [a.textContent, a.getAttribute("href")]))
    .toEqual([["Gate[2", "zicode-note://East%5B2"], ["West", "zicode-note://West"]]);
});

it("does not leak a literal code link into prose after an incomplete opener", () => {
  const prefix = "[[unclosed " + tick + demo + tick + " ";
  expect(wikilinkMarkdown(prefix + link)).toBe(prefix + converted);
});

it("skips long runs of unmatched brackets without hiding the next complete link", () => {
  const prefix = "[".repeat(50_000) + " before ";
  expect(wikilinkMarkdown(prefix + link) === prefix + converted).toBe(true);
});
