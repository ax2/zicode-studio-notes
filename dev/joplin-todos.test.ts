import { webcrypto } from "node:crypto";
import { getLocale, renderMarkdown, setLocale } from "@zicode/studio-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { wikilinkMarkdown } from "../src/note-links";
import { createGateway } from "./gateway";
import { id, item, tar, type Member } from "./jex-fixture";
import { noteBytes } from "./library/model";

const scope = ["programming", "jex-tasks"] as const;
const locale = getLocale();
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
  setLocale(locale);
  vi.unstubAllGlobals();
});

const parent = "parent_id: " + id(1) + "\n";
const task = parent + "is_todo: 1\n";
function archive(...notes: Member[]) {
  const data = new Uint8Array(tar(item(1, 2, "车站"), ...notes));
  return Object.assign(new File([data], "出发.jex"), { arrayBuffer: async () => data.slice().buffer });
}

function setup() {
  const api = createGateway(false);
  const load = (file: File, digest?: string, mode?: "skip") =>
    api.importExternal!(...scope, file, digest, undefined, mode);
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  const read = async (title: string, book?: string) => {
    const row = (await list()).find(n => n.title === title && (!book || n.notebookId === book))!;
    return (await api.get(...scope, row.notebookId, row.id)).note;
  };
  return { load, list, read };
}

function preview(text: string) {
  const page = document.createElement("article");
  page.innerHTML = renderMarkdown(wikilinkMarkdown(text));
  return page;
}

it.each(["zh-CN", "en"] as const)("previews, migrates and reimports Joplin tasks in %s", async language => {
  setLocale(language);
  const zh = language === "zh-CN";
  const { load, list, read } = setup();
  const before = await list();
  const file = archive(
    item(2, 1, "买票", task + "todo_completed: 0\ntodo_due: 1798761600000\n"),
    item(3, 1, "带伞\n\n[出站](:/" + id(4) + ")", task +
      "todo_completed: 1798790400123\ntodo_due: 1798848000000\nuser_created_time: 2025-05-02T00:00:00Z\n"),
    item(4, 1, "路线\n\n北门。", parent + "is_todo: 0\ntodo_completed: 1798790400000\n"),
    item(5, 1, "证件\n\n<p><strong>护照</strong></p>", task + "markup_language: 2\n"),
    item(6, 5, "出行"), item(7, 6, "", "note_id: " + id(3) + "\ntag_id: " + id(6) + "\n"),
    item(8, 1, "删除", task + "deleted_time: 2025-01-01T12:00:00Z\n"),
    item(9, 1, "锁定", task + "encryption_applied: 1\n"),
  );
  const review = await load(file);
  expect(await list()).toEqual(before);
  expect(review.warnings.some(message => message.includes("3") && /提醒|reminder/.test(message))).toBe(true);
  const snippets = review.preview[0].entries!.map(n => n.snippet);
  expect(snippets[0]).toContain(zh ? "未完成" : "Open");
  expect(snippets[0]).toContain("2027-01-01 00:00:00 UTC");
  expect(snippets[1]).toContain(zh ? "已完成" : "Completed");
  expect(snippets[1]).toContain("2027-01-01 08:00:00.123 UTC");
  expect(snippets[3]).toContain("护照");
  expect(snippets[3]).not.toContain("<strong>");
  await load(file, review.digest);
  const open = await read("买票");
  const done = await read("带伞");
  const route = await read("路线");
  expect(route.content).toBe("北门。");
  expect(open.content).toMatch(/^- \[ \] 买票\n/);
  expect(open.content).toContain("2027-01-01 00:00:00 UTC");
  expect(done).toMatchObject({ tags: ["出行"], createdAt: "2025-05-02T00:00:00.000Z" });
  expect(done.content).toContain("2027-01-02 00:00:00 UTC");
  expect(done.content).toContain("2027-01-01 08:00:00.123 UTC");
  expect(done.content).toContain("[出站](zicode-note://" + route.notebookId + "/" + route.id + ")");
  expect(preview(open.content).querySelector("input[type=checkbox][disabled]:not(:checked)")).not.toBeNull();
  expect(preview(done.content).querySelector("input[type=checkbox][disabled]:checked")).not.toBeNull();
  expect((await read("证件")).content).toBe("- [ ] 证件\n\n**护照**");
  const repeat = await load(file);
  expect((await load(file, repeat.digest, "skip")).skippedNotes).toBe(4);
  const copies = await load(file, repeat.digest);
  const fresh = await read("带伞", copies.notebooks![0].id);
  expect(fresh.content).toContain("zicode-note://" + fresh.notebookId + "/");
  expect(await read("带伞", done.notebookId)).toEqual(done);
});

it.each(["zh-CN", "en"] as const)("shows code and the stop after a long URL before importing a task in %s", async language => {
  setLocale(language);
  const { load, list, read } = setup();
  const before = await list();
  const url = "https://example.invalid/" + "route/".repeat(184) + "(end)";
  const body = "核对 \x60route_a_01\x60，查看[线路图](" + url + ' "行车路线")，在东门上车。';
  const other = body.replace("东门", "西门");
  const code = "\x60\x60\x60text\nstand_no_12\n\x60\x60\x60\n\n从[候车室][waiting]出发。\n\n[waiting]: :/" + id(5) + ' "班次"';
  const prepare = (source: string) => archive(
    item(2, 1, "北站出发\n\n" + source, task + "todo_due: 1798761600000\n"),
    item(3, 1, "南站出发\n\n" + other, task + "todo_due: 1798761600000\n"),
    item(4, 1, "核对接驳站\n\n" + code, task + "todo_completed: 1798790400123\n"),
    item(5, 1, "候车室\n\n" + body, parent),
  );
  const file = prepare(body);
  const review = await load(file);
  const snippets = review.preview[0].entries?.map(n => n.snippet);
  expect(snippets).toEqual([
    expect.stringMatching(/2027-01-01 00:00:00 UTC · 核对 route_a_01，查看线路图，在东门上车。$/),
    expect.stringMatching(/2027-01-01 00:00:00 UTC · 核对 route_a_01，查看线路图，在西门上车。$/),
    expect.stringMatching(/2027-01-01 08:00:00\.123 UTC · stand_no_12 从候车室出发。$/),
    body.slice(0, 120) + "…",
  ]);
  const changed = prepare(body.replace("(end)", "(new)"));
  expect((await load(changed)).preview).toEqual(review.preview);
  await expect(load(changed, review.digest)).rejects.toThrow(/预览|preview/i);
  expect(await list()).toEqual(before);
  await load(file, review.digest);
  expect((await read("北站出发")).content.endsWith(body)).toBe(true);
  expect((await read("南站出发")).content.endsWith(other)).toBe(true);
  const target = await read("候车室");
  expect(target.content).toBe(body);
  expect((await read("核对接驳站")).content).toContain("stand_no_12\n\x60\x60\x60\n\n从[候车室](zicode-note://" +
    target.notebookId + "/" + target.id + ' "班次")出发。');
});

it("counts empty HTML notes only after converting tasks and keeps their fallback dates", async () => {
  setLocale("en");
  const { load, read } = setup();
  const html = "markup_language: 2\n";
  const file = archive(
    item(2, 1, "Check in\n\n<span style='display:none'>hidden</span>", task + html +
      "todo_completed: 1798790400123\nuser_updated_time: 2026-02-30T10:00:00Z\nupdated_time: 2026-02-23T17:45:16.125+08:00\n"),
    item(3, 1, "Empty", parent + html),
  );
  const review = await load(file);
  expect(review.warnings).toContain("HTML notes with no readable text (1) will keep their titles and metadata only.");
  expect(review.preview[0].entries![0].snippet).toBe("Completed · Completed at 2027-01-01 08:00:00.123 UTC");
  await load(file, review.digest);
  expect(await read("Check in")).toMatchObject({
    content: "- [x] Check in\n\nCompleted at 2027-01-01 08:00:00.123 UTC",
    updatedAt: "2026-02-23T09:45:16.125Z",
  });
  expect((await read("Empty")).content).toBe("");
});

it("never promotes a task title to a Markdown link, external resource, or inline markup", async () => {
  const { load, read } = setup();
  const title = "![示例](https://example.invalid/x) [[路线]] [链接](:/" + id(3) + ") *标题* &amp;";
  const file = archive(item(2, 1, title, task), item(3, 1, "路线\n\n正文", parent));
  await load(file, (await load(file)).digest);
  const page = preview((await read(title)).content);
  expect(page.querySelector("a,img,em,strong")).toBeNull();
  expect(page.textContent!.trim()).toBe(title);
});

it("flags bad dates without marking an indeterminate task as open or completed", async () => {
  setLocale("en");
  const { load, read } = setup();
  const file = archive(
    item(2, 1, "复核\n\n原文", task + "todo_completed: unknown\ntodo_due: 1798761600000\n"),
    item(3, 1, "继续", task + "todo_completed: 1798790400000\ntodo_due: 9999999999999999999\n"),
    item(4, 1, "未安排", task + "todo_completed: -1\ntodo_due: 0\n"),
  );
  const review = await load(file);
  expect(review.warnings.some(message => /2/.test(message) && /invalid/i.test(message))).toBe(true);
  expect(review.preview[0].entries![0].snippet).toMatch(/unknown/i);
  await load(file, review.digest);
  const bad = (await read("复核")).content;
  expect(bad).toContain("2027-01-01 00:00:00 UTC");
  expect(bad).toContain("原文");
  expect(bad).toMatch(/unknown/i);
  expect(bad).not.toContain("- [");
  expect((await read("继续")).content).toMatch(/^- \[x\] 继续/);
  expect((await read("未安排")).content).toBe("- [ ] 未安排");
});

it("rejects over-limit converted text and a changed completion after preview without any writes", async () => {
  const { load, list } = setup();
  const before = await list();
  const open = archive(item(2, 1, "开门", task + "todo_completed: 0\n"));
  const changed = archive(item(2, 1, "开门", task + "todo_completed: 1798790400000\n"));
  await expect(load(changed, (await load(open)).digest)).rejects.toThrow(/预览|preview/i);
  const large = archive(item(2, 1, "开门\n\n" + "x".repeat(noteBytes), task));
  await expect(load(large)).rejects.toThrow(/限制|limit/i);
  expect(await list()).toEqual(before);
});
