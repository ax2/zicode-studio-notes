import { expect, it } from "vitest";
import { taskBodySnippet } from "./library/joplin-task-preview";

it.each([
  ["检查 \x60a_b_c\x60 和 \x60\x60a\x60b\x60\x60。", "检查 a_b_c 和 a\x60b。"],
  ["核对 route_a_01，保留 \\*原文\\*。", "核对 route_a_01，保留 *原文*。"],
  ["核对 \x60[路](sample) **a**\x60 和 \x60A\\B\x60。", "核对 [路](sample) **a** 和 A\\B。"],
  ["~~~txt\nline_1_2\nline *x*\n~~~\n\n**出发**", "line_1_2 line *x* 出发"],
  ["    first_line_01\n    before\\after\n\nNext", "first_line_01 before\\after Next"],
  ["# 标题\n\n> **注意**在*南门*集合\n>\n> - 甲\n> - 乙  \n>   丙", "标题 注意在南门集合 甲 乙 丙"],
  ["参见[地图 \\[东\\]](https://example.invalid/a(b) '括号 ( )')到东门", "参见地图 [东]到东门"],
  ["查看[**入口** \x60a_b_c\x60](<:/abcdef> \"另见西站\")，带伞。", "查看入口 a_b_c，带伞。"],
  ["核对[入口][编号]和[车次][]\n\n[编号]: :/ab \"备注\"\n[车次]: :/cd", "核对入口和车次"],
  ["![](https://example.invalid/map.jpg)查看![站台][站点]。\n\n[站点]: :/ab", "查看站台。"],
  ["请看 [入口][未定义]。", "请看 [入口][未定义]。"],
  ["A &amp; B  \n  C", "A & B C"],
  ["[站名]: :/abc", ""],
  ["", ""],
])("keeps visible task text for %j", (input, expected) => {
  expect(taskBodySnippet(input)).toBe(expected);
});

it.each(["", "#进站", '#进站 "北口"', " '步行'"])("hides internal Joplin destinations in literal examples %s", suffix => {
  const example = "[站台](:/" + "a0".repeat(16) + suffix + ")";
  const sample = "先读 \x60" + example + "\x60。\n\n~~~\n" + example + " route_a_01\n~~~";
  expect(taskBodySnippet(sample)).toBe("先读 [站台]。 [站台] route_a_01");
});

it("limits a snippet by visible text and omits a partial grapheme", () => {
  const start = "去".repeat(118);
  expect(taskBodySnippet("**" + start + "**👩‍🚀去")).toBe(start + "…");
  expect(taskBodySnippet("**" + start + "**🚀")).toBe(start + "🚀");
});

it("does not show a partial URL when the parser window ends inside a destination", () => {
  const url = "https://example.invalid/(north)/" + "line/".repeat(20000);
  expect(taskBodySnippet("查看[站台](" + url + ")，到西门。")).toBe("查看站台，到西门。");
});

it("keeps literal examples while compacting links, titles and images in a long body", () => {
  const address = "https://example.invalid/" + "place".repeat(1200);
  const sample = "\x60[不改](sample)\x60 · [取票 **北站**](" + address + " '提示')";
  const image = "![站牌](" + address + ")，请带证件。";
  const block = "\n\n~~~\n[示例](code)\n~~~\n";
  expect(taskBodySnippet(sample + image + block)).toBe("[不改](sample) · 取票 北站站牌，请带证件。 [示例](code)");
});

it("does not parse literal HTML examples in a Markdown task as markup", () => {
  expect(taskBodySnippet("<p>示例</p>\n\n正文")).toBe("<p>示例</p> 正文");
  expect(taskBodySnippet("查看 \x60<img src='sample'>\x60 示例。")).toBe("查看 <img src='sample'> 示例。");
});

it("keeps the work for an ordinary long body bounded and handles nested quotations", () => {
  expect(taskBodySnippet("甲".repeat(1024 * 300))).toBe("甲".repeat(120) + "…");
  expect(taskBodySnippet(">".repeat(3200) + " 先下后上")).toBe("先下后上");
});
