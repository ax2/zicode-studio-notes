import { expect, it } from "vitest";
import { continueNoteList } from "./note-line-edit";

const ticks = "\x60".repeat(3);

function enter(before: string, after = "", selected = 0) {
  return continueNoteList({ value: before + after, selectionStart: before.length, selectionEnd: before.length + selected });
}

it.each([
  [ticks + "text\n7. 模板起点", "\n" + ticks],
  [ticks + "\n- ", "\n" + ticks],
  ["~~~~\n~~~\n* 原文", "\n~~~~"],
  ["~~~\r\n9) 原文", "\r\n~~~"],
  ["~~~~\n" + ticks + "\n+ 样例", ""],
  ["示例\n\n~~~txt\n- [ ]", ""],
  ["- ~~~\n  8. 任务", "\n  ~~~"],
  ["1. " + ticks + "text\n   - ", "\n   " + ticks],
  ["> ~~~\n> - 示例\n> + ", "\n> ~~~"],
  ["- " + ticks + "js", ""],
  ["- 模板\n    ~~~text\n    - 原样", "\n    ~~~"],
  ["1. 模板\n   - 示例\n     ~~~\n     9) ", "\n     ~~~"],
  ["- 模板\n\t~~~\n\t7. 原样", ""],
  ["- 模板\n    - ~~~\n      + 子项", "\n      ~~~"],
  ["    - ", ""],
  ["\t7. 站台", ""],
  ["标题\n\n    * 内容", ""],
  ["- 原列表\n\n结束\n    - ", ""],
  ["1. 示例\n       - 独立代码", ""],
  ["-    原文\n         - 相对缩进代码", ""],
  ["- 父项\n    - 子项\n          + 相对缩进代码", ""],
  ["9".repeat(24) + ". 车次编号", ""],
  ["9".repeat(340) + ") 标识", ""],
  ["0000000001. 正文", ""],
  ["999999999. 最大编号", ""],
  ["999999999) 最大编号", ""],
  ["正文中 1. 空格", ""],
  ["9.无空格", ""],
])("leaves Enter to the editor for a literal or non-list marker in case %#", (before, after) => {
  expect(enter(before, after)).toBeUndefined();
});

it.each([
  ["- 第一项", "- "],
  ["  + 第二项", "  + "],
  ["   * 第三项", "   * "],
  ["  9) 下一班", "  10) "],
  ["999999998. 末班车", "999999999. "],
  ["- 父项\n    - 子项", "    - "],
  ["-    原文\n        - 子项", "        - "],
  ["-\t原文\n       2) 子项", "       3) "],
  ["- 父项\n\t* 子项", "\t* "],
  ["1. 父项\n    1) 子项\n    2) 子项", "    3) "],
  ["2. 父项\n   补充说明\n    - 子项", "    - "],
  ["- 父项\n    - 子项\n        * 叶子", "        * "],
  ["~~~txt\n- 示例\n~~~\n8. 正文", "9. "],
  ["~~~\n~~~\n- 重新开始", "- "],
  ["> ~~~\n> - 示例\n+ 正文", "+ "],
  ["- " + ticks + "\n  8. 示例\n9) 正文", "10) "],
  ["- " + ticks + "inline" + ticks, "- "],
  ["- 示例 ~~~", "- "],
  ["- 模板\n  ~~~\n  8. 示例\n- 正文", "- "],
  ["- 模板\n    ~~~\n    - 示例\n  ~~~\n    - 正文", "    - "],
  ["- 甲\n    - 乙\n      ~~~\n      - 原样\n    + 正文", "    + "],
])("continues a real item and keeps its suffix in case %#", (before, prefix) => {
  const result = before + "\n" + prefix;
  expect(enter(before, "后文")).toMatchObject({ next: result + "后文", cursor: result.length });
});

it.each(["- ", "  + ", "9. ", "999999999) "])("still exits an empty item %j", marker => {
  expect(enter("早班\n" + marker, "\n末班")).toMatchObject({ next: "早班\n\n末班", cursor: 3 });
});

it("does not replace selected text or use future fences to change the current line", () => {
  expect(enter("- 早班", "车", 1)).toBeUndefined();
  expect(enter("- 早班", "\n~~~\n- ")).toMatchObject({ next: "- 早班\n- \n~~~\n- " });
});
