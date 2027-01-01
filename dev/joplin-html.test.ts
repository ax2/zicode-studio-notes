import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar, type Member } from "./jex-fixture";
import { readHtml } from "./library/markup";
import { noteBytes } from "./library/model";

const scope = ["programming", "jex-html"] as const;
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => vi.unstubAllGlobals());

const markdown = "从北门右转。\n\n\x60<p>示例</p>\x60\n\n<a href=\":/" + id(2) + "\">保留示例</a>";
const info = "parent_id: " + id(1) + "\nmarkup_language: 2\n";
const body = [
  "<h2>周末</h2><p>从<strong>北门</strong>出发。</p><ul><li>车票</li><li>清水</li></ul>",
  '<p>查看<a href=":/' + id(3) + '">候车室 [北门]</a>与<a href="https://example.invalid/map">地图</a>。</p>',
  '<p><a href="file:///not-a-real-note">其他文件</a></p><img src=":/' + id(4) + '" alt="站台图">',
  "<style>omitted-style</style><script>omitted-script</script><div hidden>omitted-hidden</div>",
  '<code>[示例](:/' + id(3) + ')</code>',
].join("");
const extra = item(7, 1, '返程\n\n<p>点击<a href=":/' + id(3) + '">北门</a></p>', info);

function archive(html = body, ...more: Member[]) {
  const data = new Uint8Array(tar(
    item(1, 2, "旅行"),
    item(2, 1, "行前通知\n\n" + html, info + "user_created_time: 2025-05-01T08:30:00Z\n"),
    item(3, 1, "候车室\n\n" + markdown, "parent_id: " + id(1) + "\nmarkup_language: 1\n"),
    item(4, 4, "站台图"), ["resources/" + id(4) + ".png", "example"],
    item(5, 5, "出行"), item(6, 6, "", "note_id: " + id(2) + "\ntag_id: " + id(5) + "\n"),
    ...more,
  ));
  return Object.assign(new File([data], "路线.jex"), { arrayBuffer: async () => data.slice().buffer });
}

function setup() {
  const api = createGateway(false);
  const load = (file: File, digest?: string, mode?: "skip") =>
    api.importExternal!(...scope, file, digest, undefined, mode);
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  const get = async (title: string, book?: string) => {
    const note = (await list()).find(n => n.title === title && (!book || book === n.notebookId))!;
    return (await api.get(...scope, note.notebookId, note.id)).note;
  };
  return { load, list, get };
}

it.each(["b", "em", "a", "h3"])("keeps JEX examples inside %s literal without masking the next real link", async tag => {
  const { load, get } = setup();
  const example = "[示例](:/" + id(3) + ")\n[缺失](:/" + id(8) + ")";
  const attrs = tag === "a" ? ' href=":/' + id(3) + '"' : "";
  const file = archive("<" + tag + attrs + "><code>" + example + "</code></" + tag + ">" +
    '<p><a href=":/' + id(3) + '">实际路线</a></p>');
  const review = await load(file);
  expect(review.warnings.join(" ")).not.toMatch(/链接找不到目标|unresolved link/);
  if (tag === "a") expect(review.warnings.join(" ")).toMatch(/链接无法转换|unsupported link/);
  await load(file, review.digest);
  const target = await get("候车室");
  const { content } = await get("行前通知");
  expect(content).toContain("\x60\x60\x60\n" + example + "\n\x60\x60\x60");
  expect(content).toContain("[实际路线](zicode-note://" + target.notebookId + "/" + target.id + ")");
});

it("removes a literal Joplin target before clipping the example and leaves the stored code alone", async () => {
  const { load, get } = setup();
  const prefix = "文".repeat(109);
  const example = "[示例](:/" + id(3) + ")";
  const file = archive(prefix + "<code>" + example + "</code>，见正文。");
  const preview = await load(file);
  expect(preview.preview[0].entries?.[0].snippet).toBe(prefix + "[示例]，见正文。");
  await load(file, preview.digest);
  expect((await get("行前通知")).content).toContain(example);
});

it("previews the visible code and link label without changing the source or a Markdown note", async () => {
  const { load, list, get } = setup();
  const url = "https://example.invalid/" + "route/".repeat(32);
  const file = archive('<h2>集合</h2><p>检查 <code>first\x60\x60second</code>。</p>' +
    '<p>查看<a href="' + url + '">地图</a>，在<strong>南门</strong>见。</p>' +
    '<div aria-hidden="true">保密</div><script>omit()</script><p>带好门票。</p>');
  const before = await list();
  const review = await load(file);
  expect(review.preview[0].entries?.map(entry => entry.snippet)).toEqual([
    "集合 检查 first\x60\x60second。 查看地图，在南门见。 带好门票。", markdown.replace(/\s+/g, " "),
  ]);
  expect(await list()).toEqual(before);
  await load(file, review.digest);
  expect((await get("行前通知")).content).toContain("[地图](" + url + ")");
  expect((await get("候车室")).content).toBe(markdown);
});

it("converts only HTML notes and binds their links to this JEX without loading markup into the page", async () => {
  const { load, list, get } = setup();
  const before = await list();
  const file = archive();
  const review = await load(file);
  expect(await list()).toEqual(before);
  const snippet = review.preview[0].entries?.[0].snippet;
  expect(snippet).toContain("周末 从北门出发。");
  expect(snippet).toContain("候车室 [北门]");
  expect(snippet).not.toMatch(/:\/|omitted|<h2>|\*\*/);
  expect(review.warnings.join(" ")).toMatch(/HTML.*Markdown/);
  expect(review.warnings.join(" ")).toMatch(/媒体|图片|media/);
  expect(review.warnings.join(" ")).toMatch(/链接无法转换|unsupported link/);
  expect(review.warnings.join(" ")).toMatch(/Studio/);
  await load(file, review.digest);
  const note = await get("行前通知");
  const target = await get("候车室");
  expect(target.content).toBe(markdown);
  expect(note).toMatchObject({ tags: ["出行"], createdAt: "2025-05-01T08:30:00.000Z" });
  expect(note.content).toContain("## 周末");
  expect(note.content).toContain("从**北门**出发。");
  expect(note.content).toContain("- 车票\n- 清水");
  expect(note.content).toContain("[候车室 \\[北门\\]](zicode-note://" + target.notebookId + "/" + target.id + ")");
  expect(note.content).toContain("[地图](https://example.invalid/map)");
  expect(note.content).toContain("其他文件");
  expect(note.content).toContain("站台图");
  expect(note.content).toContain("\x60[示例](:/" + id(3) + ")\x60");
  expect(note.content).not.toMatch(/omitted-|<img|file:|<a |<h2>/);
  expect(document.querySelector("img,script,style")).toBeNull();
  expect(readHtml('<a href=":/' + id(3) + '">北门</a>')).toMatchObject({ content: "北门", unsupportedLinks: 1 });
});

it("preserves a backtick-wrapped link example and resolves only the real JEX link", async () => {
  const { load, get } = setup();
  const example = "\x60[示例](:/" + id(3) + ")\x60";
  const file = archive('<p><code>' + example + '</code> 后到<a href=":/' + id(3) + '">北门</a></p>');
  const review = await load(file);
  await load(file, review.digest);
  const target = await get("候车室");
  expect((await get("行前通知")).content).toBe("\x60\x60 " + example +
    " \x60\x60 后到[北门](zicode-note://" + target.notebookId + "/" + target.id + ")");
});

it("keeps spaces around a link when resolving an HTML note into this JEX", async () => {
  const { load, get } = setup();
  const file = archive('<p>Meet<a href=":/' + id(3) + '"> at the gate </a>by<strong> 9 </strong>am.</p>');
  const review = await load(file);
  expect(review.preview[0].entries?.[0].snippet).toBe("Meet at the gate by 9 am.");
  await load(file, review.digest);
  const target = await get("候车室");
  expect((await get("行前通知")).content).toBe(
    "Meet [at the gate](zicode-note://" + target.notebookId + "/" + target.id + ") by **9** am.");
  expect(target.content).toBe(markdown);
});

it("shows literal comparisons and years in the Joplin summary and preserves the Markdown sibling", async () => {
  const { load, get } = setup();
  const file = archive("<p>2026. 出发</p><p>&gt; 12 人</p><p>## 说明</p><p>~~文字~~</p>");
  const review = await load(file);
  expect(review.preview[0].entries?.[0].snippet).toBe("2026. 出发 > 12 人 ## 说明 ~~文字~~");
  await load(file, review.digest);
  expect((await get("行前通知")).content).toContain("2026\\. 出发");
  expect((await get("候车室")).content).toBe(markdown);
});

it("keeps the quoted speaker's link bound to the same JEX without changing a Markdown note", async () => {
  const { load, get } = setup();
  const file = archive('<p>来信</p><blockquote>请到<a href=":/' + id(3) + '">北门</a>。</blockquote><p>收到</p>');
  const review = await load(file);
  await load(file, review.digest);
  const target = await get("候车室");
  expect(target.content).toBe(markdown);
  expect((await get("行前通知")).content).toBe("来信\n\n> 请到[北门](zicode-note://" +
    target.notebookId + "/" + target.id + ")。\n\n收到");
});

it("keeps task states and numbered links to another Joplin note when importing a checklist", async () => {
  const { load, get, list } = setup();
  const html = '<ol start="5"><li><input type="checkbox" checked value="omitted">到站</li>' +
    '<li><label><input type="checkbox">查看<a href=":/' + id(3) + '">候车室</a></label></li></ol>';
  const file = archive(html);
  const before = await list();
  const review = await load(file);
  expect(await list()).toEqual(before);
  await load(file, review.digest);
  const target = await get("候车室");
  expect((await get("行前通知")).content).toBe("- [x] 5\\. 到站\n- [ ] 6\\. 查看[候车室](zicode-note://" +
    target.notebookId + "/" + target.id + ")");
});

it("leaves Joplin references in multiline examples intact and still links the paragraph after them", async () => {
  const { load, get } = setup();
  const code = "\t[示例](:/" + id(3) + ")\n\n\n\n\x60\x60\x60\n\n\n";
  const file = archive('<pre><code>' + code + '</code></pre><p><a href=":/' + id(3) + '">目的地</a></p>');
  await load(file, (await load(file)).digest);
  const note = await get("行前通知");
  const target = await get("候车室");
  const fence = "\x60".repeat(4);
  expect(note.content).toBe(fence + "\n" + code + "\n" + fence + "\n\n[目的地](zicode-note://" + target.notebookId + "/" + target.id + ")");
  expect(target.content).toBe(markdown);
});

it.each(["skip", "copies"])("chooses the correct target when importing %s", async strategy => {
  const { load, get } = setup();
  const first = archive();
  await load(first, (await load(first)).digest);
  const original = await get("候车室");
  const next = archive(body, extra);
  const review = await load(next);
  const result = await load(next, review.digest, strategy === "skip" ? "skip" : undefined);
  const book = result.notebooks![0].id;
  const target = strategy === "skip" ? original : await get("候车室", book);
  expect((await get("返程", book)).content).toBe("点击[北门](zicode-note://" + target.notebookId + "/" + target.id + ")");
  expect(await get("候车室", original.notebookId)).toEqual(original);
});

it("rejects stale conversions, excessive nesting and oversized raw or converted bodies without writing", async () => {
  const { load, list } = setup();
  const before = await list();
  const review = await load(archive());
  await expect(load(archive("<p>修改后</p>"), review.digest)).rejects.toMatchObject({ code: "invalid_parameters" });
  for (const text of ["<section>".repeat(70) + "深层", "<style>" + "x".repeat(noteBytes) + "</style>", "_".repeat(noteBytes / 2 + 1)]) {
    await expect(load(archive(text))).rejects.toThrow();
  }
  expect(await list()).toEqual(before);
});

it.each(["ol", "ul"])("rewrites only links outside an initial %s code sample", async tag => {
  const { load, get } = setup();
  const example = "[示例](:/" + id(3) + ")\n[缺失](:/" + id(8) + ")";
  const file = archive("<" + tag + "><li><pre>" + example + "</pre></li></" + tag + ">" +
    '<p><a href=":/' + id(3) + '">实际路线</a></p>');
  const review = await load(file);
  expect(review.warnings.join(" ")).not.toMatch(/链接找不到目标|unresolved link/);
  await load(file, review.digest);
  const target = await get("候车室");
  const { content } = await get("行前通知");
  expect(content).toContain("\x60\x60\x60\n" + example + "\n\x60\x60\x60");
  expect(content).toContain("[实际路线](zicode-note://" + target.notebookId + "/" + target.id + ")");
});

it("never converts locked or deleted entries and warns about an unavailable link without guessing", async () => {
  const { load, list, get } = setup();
  const file = archive('<p>请看<a href=":/' + id(8) + '">旧稿</a></p>',
    item(8, 1, "锁定\n\n" + "<div>".repeat(100), info + "is_locked: 1\n"),
    item(9, 1, "已删除\n\n" + "<div>".repeat(100), info + "deleted_time: 100\n"));
  const review = await load(file);
  expect(review.warnings.join(" ")).toMatch(/链接找不到目标|unresolved link/);
  await load(file, review.digest);
  expect(await list()).toHaveLength(3);
  expect((await get("行前通知")).content).toBe("请看[旧稿](:/" + id(8) + ")");
});

it("warns before keeping metadata alone when an HTML body has no readable text", async () => {
  const { load, get } = setup();
  const file = archive("<style>hidden</style><div hidden>hidden</div>");
  const review = await load(file);
  expect(review.warnings.join(" ")).toMatch(/没有可读正文|no readable text/i);
  await load(file, review.digest);
  expect(await get("行前通知")).toMatchObject({ title: "行前通知", content: "", tags: ["出行"] });
});
