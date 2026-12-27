import { expect, it } from "vitest";
import { safeFileName } from "../src/notesLogic";

it.each([
  ["a/b:c", "a-b-c"],
  [" 中文😀. . ", "中文😀"],
  ["   ... ", "notes"],
  ["\t  ", "notes"],
  ["开头\u0000:*?结尾", "开头-结尾"],
  ["a-\u001f\u0001*\ud800|b", "a--b"],
  ["a\u007f\u0080b", "a\u007f\u0080b"],
  ["a\ud800b", "a-b"],
  ["标题\r\n\t回车", "标题 回车"],
  ["con", "_con"],
  ["NUL.txt", "_NUL.txt"],
  ["Aux .v2", "_Aux .v2"],
  ["LPT9", "_LPT9"],
  ["CoM¹", "_CoM¹"],
  ["PRN...", "_PRN"],
  ["console", "console"],
  ["COM10", "COM10"],
])("builds a portable name from %j", (title, stem) => {
  expect(safeFileName(title)).toBe(stem);
});

it.each(["🌻", "e\u0301", "🇨🇳", "👩🏽‍💻", "1️⃣", "👨‍👩‍👧‍👦"])("keeps or omits the entire %s grapheme", cluster => {
  const prefix = "甲".repeat(120 - cluster.length);
  expect(safeFileName(prefix + cluster + "x")).toBe(prefix + cluster);
  expect(safeFileName(prefix + "乙" + cluster + "x")).toBe(prefix + "乙");
  expect(safeFileName(prefix + "." + cluster)).toBe(prefix);
});

it("respects the stem limit even when reserving a device prefix or omitting the only cluster", () => {
  expect(safeFileName("CON." + "汉".repeat(120))).toBe("_CON." + "汉".repeat(115));
  expect(safeFileName("a" + "\u0301".repeat(120))).toBe("notes");
});
