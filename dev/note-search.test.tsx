import { cleanup, render } from "@testing-library/react";
import { getLocale } from "@zicode/studio-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent } from "../src/NotesApp";
import { highlightSegments, searchResultText } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const scope = ["programming", "search"] as const;
const prefix = "会务手记，提前确认交通和活动时间。".repeat(18);
afterEach(cleanup);

async function setup() {
  const gateway = createGateway(false);
  const list = async (query: string, tag?: string) => (await gateway.list(...scope, { query, tag })).snapshot!;
  const book = (await list("")).notebooks[0].id;
  const add = async (title: string, content: string, tags: string[] = []) =>
    (await gateway.create(...scope, book, { title, content, tags })).note;
  return { gateway, list, add };
}

it("keeps identifier separators around a partial match without inventing a second hit", async () => {
  const { list, add } = await setup();
  await add("Code", prefix + "\n\x60\x60\x60ts\ncheckId = late_check_id;\n\x60\x60\x60");
  const result = (await list("checkId")).notes[0].snippet!;
  const text = searchResultText(result, "checkId");
  expect(text).toContain("checkId = late_check_id;");
  expect(highlightSegments(text, "checkId").filter(s => s.match).map(s => s.text)).toEqual(["checkId"]);
});

it("does not create a body match by stripping Markdown from a title-only result", () => {
  const text = searchResultText("a**bc**", "abc");
  expect(highlightSegments(text, "abc").some(s => s.match)).toBe(false);
});

it("shows distinct body matches while keeping the link index and non-body searches unchanged", async () => {
  const { list, add } = await setup();
  await add("展馆小记", prefix + "\n闭馆前在**晚场地图**上标记南门。", ["安排"]);
  await add("灯光小记", prefix + "\n请领取晚场地图，到二楼找灯光。", ["观展"]);
  const all = await list("");
  const hits = await list("  晚场地图  ");
  expect(hits.notes.map(n => n.snippet)).toEqual([expect.stringContaining("二楼"), expect.stringContaining("南门")]);
  expect(hits.notes.every(n => n.snippet!.length <= 120 && n.snippet!.indexOf("晚场地图") <= 14)).toBe(true);
  expect(hits.linkTargets).toEqual(all.linkTargets);
  expect(hits.taggedNotes).toEqual(all.taggedNotes);
  expect((await list("晚场地图", "安排")).notes.map(n => n.title)).toEqual(["展馆小记"]);
  expect((await list("小记")).notes).toEqual(all.notes.slice(0, 2));
  expect((await list("观展")).notes).toEqual(all.notes.slice(0, 1));
  expect((await list("灯光小记 会务手记")).notes).toEqual(all.notes.slice(0, 1));
  expect(await list("   ")).toEqual(all);
});

it.each([
  ["İzmir 夏季路线和街角的花园。", "路线", ["路线"]],
  ["İzmir İZMİR", "izmir", []],
  ["İzmir i İ", "i", ["İ", "i", "i", "İ"]],
  ["İzmir İZMİR", "İz", ["İz", "İZ"]],
  ["e\u0301 与 👩🏽‍💻", "e", ["e\u0301"]],
  ["👩🏽‍💻 整理 👩🏽‍💻", "💻", ["👩🏽‍💻", "👩🏽‍💻"]],
  ["a+b [A+B] a.b", "A+B", ["a+b", "A+B"]],
])("highlights the original graphemes in %s for %s", (value, query, expected) => {
  const slices = highlightSegments(value, query);
  expect(slices.map(s => s.text).join("")).toBe(value);
  expect(slices.filter(s => s.match).map(s => s.text)).toEqual(expected);
});

it("clips a long match context without cutting an emoji, splitting a combining mark or lowercasing the result", async () => {
  const { list, add } = await setup();
  const group = "👩🏽‍💻e\u0301";
  await add("工作手记", "İ".repeat(40) + group.repeat(25) + "Report+9" + group.repeat(35));
  const snippet = (await list("report+9")).notes[0].snippet!;
  expect(snippet).toContain("Report+9");
  expect(snippet.length).toBeLessThanOrEqual(120);
  expect(snippet.startsWith("…") && snippet.endsWith("…")).toBe(true);
  expect(snippet.replaceAll("👩🏽‍💻", "").replaceAll("e\u0301", "").replace("Report+9", "").replaceAll("…", "")).toBe("");
});

it.each([
  ["接驳清单", "https://example.invalid/" + "view-".repeat(40) + "ticket"],
  ["夜班列车的接驳清单", "https://example.invalid/map(2)/" + "view-".repeat(40) + "ticket"],
  ["İzmir 接驳清单", "https://example.invalid/" + "view-".repeat(40) + "map\\)ticket"],
])("keeps the context after a long link when matching its label in %s", async (label, target) => {
  const { list, add } = await setup();
  const content = prefix + "\r\n查看 [" + label + "](" + target + ")，请到窗口取票。";
  await add("沿途开销", content);
  const result = (await list("接驳清单")).notes[0].snippet!;
  expect(result).toContain("接驳清单，请到窗口取票。");
  expect(result).not.toContain("example.invalid");
  expect((await list("ticket")).notes[0].snippet).toContain("ticket");
  expect((await list("单](")).notes[0].snippet).toContain("单](");
});

it("does not swallow ordinary text after an incomplete link or a newline", async () => {
  const { list, add } = await setup();
  await add("原文", "查看 [接驳清单](原始位置\n下一行)");
  expect((await list("接驳清单")).notes[0].snippet).toBe("查看 [接驳清单](原始位置…");
});

it("does not lose the hit when the proposed start falls inside an unusually long grapheme", async () => {
  const { list, add } = await setup();
  await add("合字", "开头" + "a" + "\u0301".repeat(150) + "找我" + prefix);
  expect((await list("找我")).notes[0].snippet).toMatch(/^…找我/);
});

it("keeps a first-line hit, an exact boundary, Windows line endings and a long search bounded", async () => {
  const { list, add } = await setup();
  const term = "e".repeat(118);
  await add("多行", "甲".repeat(50) + "\r\n" + term + "\r\n不相关的下一行");
  await add("原样", "开头 " + "Z".repeat(117));
  expect((await list(term)).notes[0].snippet).toBe("…" + term + "…");
  expect((await list("开头")).notes[0].snippet).toBe("开头 " + "Z".repeat(117));
  const long = "界".repeat(500);
  await add("很长", prefix + long);
  expect((await list(long)).notes[0].snippet).toBe("…" + "界".repeat(118) + "…");
});

it.each([
  ["空格分隔 foo  bar 的文字", "foo  bar", "foo  bar"],
  ["先检查。\n\n\x60\x60\x60text\nlate_check = 17\n\x60\x60\x60\n\n然后再试。", "LATE_CHECK", "late_check"],
  ["变量 \x60open_file_name\x60 的值。", "open_file_name", "open_file_name"],
  [prefix + "\n查看 [路线](https://example.invalid/meeting-room)", "meeting-room", "meeting-room"],
  [prefix + "İzmir **起点**在东侧", "起点", "起点"],
])("keeps the match visible in the rendered result %#", async (body, query, expected) => {
  const { gateway, add } = await setup();
  await add("位置", body, []);
  const store = createNotesStore({
    isolated: true, gateway, notify: vi.fn(), getTarget: () => ({ sceneId: scope[0], workspaceId: scope[1] }),
  });
  try {
    store.setState({ query });
    await store.getState().load();
    const view = render(<NotesContent store={store} />);
    expect(view.container.querySelector(".notes-result-snippet mark")?.textContent).toBe(expected);
    expect(view.container.querySelector(".notes-results-meta [aria-live]")?.textContent)
      .toBe(getLocale() === "en" ? "1 note" : "1 篇笔记");
  } finally {
    store.getState().destroy();
  }
});
