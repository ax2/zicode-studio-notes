import { expect, it } from "vitest";
import { linkSnippet } from "./note-link-snippet";

const tick = "\x60";
const ticks = tick.repeat(3);

it.each([
  ["", ""],
  ["   \t\n  ", ""],
  ["- 早班\n- 末班", "早班 末班"],
  ["## **早班**\n_说明_ *检票* __凭票__ ~~延误~~", "早班 说明 检票 凭票 延误"],
  ["备选 东站_四号_出口 gate_east_02", "备选 东站_四号_出口 gate_east_02"],
  ["gate__east__02 和 station_a 站台_b", "gate__east__02 和 station_a 站台_b"],
  ["_gate_east_02_ 与 **车站**", "gate_east_02 与 车站"],
  ["查看 [gate_east_02](zicode-note://book/id) 上车", "查看 gate_east_02 上车"],
  ["换乘 [东门](https://example.invalid/a_(b)) 等候", "换乘 东门 等候"],
  ["- " + tick + "gate_west_3" + tick + " 进站", "gate_west_3 进站"],
  [tick + "_raw_ **demo**" + tick, "_raw_ **demo**"],
  [tick.repeat(2) + "a" + tick + "b" + tick.repeat(2), "a" + tick + "b"],
  [tick + "[示例](local)" + tick, "[示例](local)"],
  ["**出发**" + tick + "gate_west_3" + tick, "出发gate_west_3"],
  ["~~~plain\r\n**gate** _A_ + _B_\r\n~~~\r\n出发", "**gate** _A_ + _B_ 出发"],
  [ticks + "ts\nconst route_id = a_b_c\n" + ticks + "\n**注释**", "const route_id = a_b_c 注释"],
  [ticks + "\n- [ ] gate_1_2", "- [ ] gate_1_2"],
  ["    *raw* + _raw_", "*raw* + _raw_"],
  ["1. ~~~text\n   a_b_1\n   ~~~\n**换乘**", "a_b_1 换乘"],
  ["**" + tick + "gate_east_02" + tick + "** 入口", "gate_east_02 入口"],
  ["[" + tick + "gate_west_01" + tick + "](zicode-note://book/id) 等候", "gate_west_01 等候"],
  ["[站台](https://example.invalid/" + "x".repeat(200) + ")", "站台"],
  ["[东站](/" + tick + "path" + tick + ") " + tick + "west_01" + tick, "东站 west_01"],
  ["\uE0000\uE000 " + tick + "**例子**" + tick, "\uE0000\uE000 **例子**"],
  ["~~~~\n~~~\nroute_east_01\n~~~\n~~~~", "~~~ route_east_01 ~~~"],
  ["~~~\n" + ticks + "ts\nroute_west_02\n" + ticks + "\n~~~", ticks + "ts route_west_02 " + ticks],
  ["> ~~~text\n> gate_west_03\n> ~~~\n**下一站**", "> gate_west_03 下一站"],
  ["🚉".repeat(24), "🚉".repeat(24)],
  ["a".repeat(47) + "👨‍👩‍👦出站", "a".repeat(47) + "…"],
  ["a".repeat(47) + "e\u0301站台", "a".repeat(47) + "…"],
])("previews the existing snippet as plain text in case %#", (raw, expected) => {
  expect(linkSnippet(raw)).toBe(expected);
});

it("accepts a missing summary without requesting content", () => {
  expect(linkSnippet()).toBe("");
});
