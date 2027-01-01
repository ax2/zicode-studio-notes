import { expect, it } from "vitest";
import { noteLinkInput } from "./note-link-input";
import { wikilinkMarkdown } from "./note-links";

const t = "\x60", ticks = t.repeat(3);
const name = "North";
const query = "[[" + name;

it.each([
  [ticks + "md\n", ""],
  ["~~~~\n~~~\n", "\n~~~~"],
  ["1. " + ticks + "txt\r\n   ", "\r\n   " + ticks],
  ["> - ~~~\n>   ", "\n>   ~~~"],
  ["- > ~~~\n  > ", "\n  > ~~~"],
  ["    ", ""],
  ["\t", ""],
  ["> ", ""],
  ["   > Example ", ""],
  ["Use " + t, t],
  ["Use " + t + t + " " + t, t + " " + t + t],
  ["Use " + t + "a\n    sample\n", " here " + t],
  ["Use " + t + "a\r\n", "\r\nlast " + t],
  ["See \\", ""],
  ["See " + "\\".repeat(3), ""],
])("keeps the input and reader literal at boundary %#", (before, after) => {
  const text = before + query + "]]" + after;
  expect(noteLinkInput(text, before.length + query.length)).toBeUndefined();
  expect(wikilinkMarkdown(text)).not.toContain("zicode-note://North");
});

it.each([
  ["", ""],
  ["🚆 Next ", "|Gate]] end"],
  [ticks + "\ntext\n" + ticks + "\n", "]]"],
  ["> ~~~\n> Sample\n", "]]"],
  ["- ~~~\n  Example\n", "]]"],
  ["\x60\x60code\x60\x60 ", "]]"],
  ["Before " + t + " and ", "]]"],
  ["Before " + t + " and ", "]]\n\n" + t],
  ["Before " + t + " and ", "]]\n~~~\n" + t + "\n~~~"],
  ["Use " + t + "C:\\Temp\\" + t + " then ", "]]"],
  ["Use " + t + "before\r\n" + t + " then ", "]]"],
  ["A " + t + " first\n\t" + t + "\nlast " + t + " ", "]]"],
  ["Other [[with" + t + "tick]] ", "]] " + t],
  ["Before " + "\\".repeat(2), "]]"],
  ["Before " + "\\".repeat(4), "]]"],
  ["Before \\[", "]]"],
  ["Earlier [[unfinished ", "]]"],
])("keeps a genuine opening after %j", (before, after) => {
  const text = before + query + after;
  expect(noteLinkInput(text, before.length + query.length)).toEqual({ start: before.length, query: name });
  expect(wikilinkMarkdown(text + (after ? "" : "]]"))).toContain("zicode-note://North");
});

it.each(["", "[", "]]", "[[closed]]", "[[abc\nxyz", "[[old]xyz", "[".repeat(50000) + "]"])(
  "rejects input without an open title in case %#", value => {
    expect(noteLinkInput(value, value.length)).toBeUndefined();
  },
);

it("keeps the last opener after a long bracket run and handles a title edit in place", () => {
  const before = "[".repeat(50000) + " before ";
  const value = before + "[[|keep]] rest";
  expect(noteLinkInput(value, before.length + 2)).toEqual({ start: before.length, query: "" });
});
