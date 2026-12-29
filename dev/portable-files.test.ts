import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderMarkdown, t } from "@zicode/studio-sdk";
import { wikilinkMarkdown } from "../src/note-links";
import { renderNoteMarkdown } from "../src/note-markdown";
import { createGateway } from "./gateway";
import { noteBytes } from "./library/model";

const scope = ["programming", "local-files"] as const;
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => vi.unstubAllGlobals());

function file(name: string, source: string | Uint8Array) {
  const bytes = typeof source === "string" ? new TextEncoder().encode(source) : source;
  const data = new File([new Uint8Array(bytes)], name);
  return Object.assign(data, { arrayBuffer: async () => new Uint8Array(bytes).buffer });
}

function setup() {
  const api = createGateway(false);
  return {
    api,
    list: async () => (await api.list(...scope, {})).snapshot!,
    get: async (location: { notebookId: string; id: string }) => (await api.get(...scope, location.notebookId, location.id)).note,
    load: (file: File, digest?: string, target?: string, strategy?: "skip") =>
      api.importExternal!(...scope, file, digest, target, strategy),
  };
}

it("previews UTF-16 text and appends to the selected path without changing its existing notes", async () => {
  const { api, list, load, get } = setup();
  const original = await list();
  const parent = original.notebooks[0];
  const { notebook } = await api.createNotebook(...scope, { title: "随手记", parentId: parent.id });
  const { note: existing } = await api.create(...scope, notebook.id, { title: "摘录", content: "旧文", tags: ["原件"] });
  const text = "\n第一行\r\n第二行\n\n";
  const source = file("摘录.TXT", Buffer.from("\ufeff" + text, "utf16le"));
  const before = await list();
  const preview = await load(source);
  expect(preview.sample).toEqual({ title: "摘录", text });
  expect(preview.targetNotebooks).toContainEqual({
    id: notebook.id, title: parent.title + " / 随手记", risk: { sameTitle: 1, sameContent: 0 },
  });
  expect(await list()).toEqual(before);
  const added = await load(source, preview.digest, notebook.id);
  expect(added.notebooks).toEqual([]);
  expect(added.note).toMatchObject({ title: "摘录", content: text, notebookId: notebook.id });
  expect(added.note?.id).not.toBe(existing.id);
  expect((await list()).notebooks).toHaveLength(before.notebooks.length);
  expect(await get(existing)).toEqual(existing);
  expect(await get(added.note!)).toEqual(added.note);
});

it.each(["txt", "html"])("checks duplicates per selected %s notebook and rejects a new collision after preview", async format => {
  const { api, load, get, list } = setup();
  const { notebook: left } = await api.createNotebook(...scope, { title: "旅行" });
  const { notebook: right } = await api.createNotebook(...scope, { title: "旅行" });
  const source = format === "txt" ? file("午后.txt", "观荷") : file("湖边.html", "<title>午后</title><p>观荷</p>");
  const report = await load(source);
  const first = await load(source, report.digest, left.id);
  const { note: another } = await api.create(...scope, left.id, { title: "另一天", content: first.note!.content });
  const next = await load(source);
  expect(next.targetNotebooks).toContainEqual({ id: left.id, title: "旅行", risk: { sameTitle: 1, sameContent: 2 } });
  expect(next.targetNotebooks).toContainEqual({ id: right.id, title: "旅行 (2)" });
  await api.create(...scope, right.id, { title: "不相关", content: "相约东门" });
  expect((await load(source)).digest).toBe(next.digest);
  const { note: prior } = await api.create(...scope, right.id, { title: "午后", content: "新安排" });
  const before = await list();
  await expect(load(source, next.digest, right.id)).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(before);
  const current = await load(source);
  expect(current.targetNotebooks).toContainEqual({ id: right.id, title: "旅行 (2)", risk: { sameTitle: 1, sameContent: 0 } });
  const copy = await load(source, current.digest, right.id);
  expect(copy.note?.notebookId).toBe(right.id);
  expect(copy.note?.id).not.toBe(prior.id);
  for (const existing of [first.note!, another, prior]) expect(await get(existing)).toEqual(existing);
});

it("requires a new preview after changing a destination and refuses unsupported paths or mismatched files", async () => {
  const { api, load, list } = setup();
  const { notebook } = await api.createNotebook(...scope, { title: "草稿" });
  const source = file("计划.txt", "明日安排");
  const report = await load(source);
  await expect(load(source, report.digest, "missing")).rejects.toThrow();
  await expect(load(source, report.digest, notebook.id, "skip")).rejects.toThrow();
  await expect(load(file("计划.txt", "变更"), report.digest, notebook.id)).rejects.toThrow();
  await api.updateNotebook(...scope, { notebookId: notebook.id, title: "改名", icon: "📘" });
  await expect(load(source, report.digest, notebook.id)).rejects.toMatchObject({ code: "invalid_parameters" });
  const updated = await load(source);
  await api.deleteNotebook(...scope, notebook.id);
  const before = await list();
  await expect(load(source, updated.digest, notebook.id)).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(before);
});

it("reserves real numbered paths and the new-book choice before disambiguating names", async () => {
  const { api, load, list } = setup();
  const add = async (title: string, parentId?: string) =>
    (await api.createNotebook(...scope, { title, parentId })).notebook.id;
  const first = await add("读书");
  const second = await add("读书");
  const actual = await add("读书 (2)");
  const a = await add("诗选", first);
  const b = await add("诗选", second);
  const c = await add("诗选 (2)", second);
  const reserved = t("Create a new notebook");
  const named = await add(reserved);
  await add(reserved + " (2)");
  await add("Café");
  await add("Cafe\u0301");
  await add("夏 天");
  await add("夏  天");
  const before = await list();
  const source = file("心得.txt", "雨后读诗");
  const report = await load(source);
  const labels = report.targetNotebooks!;
  const label = (id: string) => labels.find(row => row.id === id)?.title;
  expect([first, second, actual].map(label)).toEqual(["读书", "读书 (3)", "读书 (2)"]);
  expect([a, b, c].map(label)).toEqual(["读书 / 诗选", "读书 / 诗选 (3)", "读书 / 诗选 (2)"]);
  expect(label(named)).toBe(reserved + " (3)");
  const visible = [reserved, ...labels.map(row => row.title.normalize().replace(/\s+/g, " ").trim())];
  expect(new Set(visible).size).toBe(visible.length);
  const copy = await load(source, report.digest, b);
  expect(copy.note?.notebookId).toBe(b);
  expect((await list()).notebooks.map(row => row.title)).toEqual(before.notebooks.map(row => row.title));
});

it("requires review when a real rename matches the generated display label exactly", async () => {
  const { api, load, list } = setup();
  await api.createNotebook(...scope, { title: "同名" });
  const { notebook } = await api.createNotebook(...scope, { title: "同名" });
  const source = file("活动.txt", "湖边散步");
  const prior = await load(source);
  await api.updateNotebook(...scope, { notebookId: notebook.id, title: "同名 (2)", icon: "📘" });
  expect((await load(source)).targetNotebooks).toEqual(prior.targetNotebooks);
  const before = await list();
  await expect(load(source, prior.digest, notebook.id)).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(before);
});

it("creates a separate document book and checks duplicates when no destination is chosen", async () => {
  const { list, load } = setup();
  const source = file("样本.txt", "完整正文");
  const first = await load(source, (await load(source)).digest);
  expect(first.notebooks?.[0]).toMatchObject({ title: "样本", id: first.note?.notebookId });
  const before = await list();
  const next = await load(source);
  expect(next.preview[0].conflicts?.[0]).toMatchObject({ sameTitle: true, sameContent: true });
  expect(await load(source, next.digest, undefined, "skip")).toMatchObject({ notebooks: [], skippedNotes: 1 });
  expect(await list()).toEqual(before);
});

it("converts detached HTML to readable Markdown without retaining active elements or local URLs", async () => {
  const { load } = setup();
  const page = [
    "<!doctype html><html><head><title>  路线   计划  </title><style>not-for-notes</style></head><body>",
    "<h2>准备</h2><p>记得 <b>带伞</b> &amp; <em>相机</em>。</p><ol><li>出发</li><li>归来</li></ol>",
    '<a href="https://example.invalid/a(b)">参考</a><a href="file:///private">不可用</a>',
    '<a href="javascript:alert(1)">失效</a><img src="/probe" alt="松树">',
    '<iframe src="/not-for-notes"></iframe><script>not-for-notes()</script><p hidden>not-for-notes</p>',
    '<pre><code>const x = 5 &lt; 7;</code></pre></body></html>',
  ].join("");
  const source = file("计划.HTM", page);
  const preview = await load(source);
  expect(preview.warnings).toHaveLength(3);
  const { note } = await load(source, preview.digest);
  expect(note?.title).toBe("路线 计划");
  for (const fragment of ["## 准备", "**带伞** & *相机*", "1. 出发\n2. 归来",
    "[参考](https://example.invalid/a%28b%29)", "不可用", "失效", "松树", "const x = 5 < 7;"])
    expect(note?.content).toContain(fragment);
  expect(note?.content).not.toMatch(/not-for-notes|file:|javascript:|\/probe|<script|<iframe/);
});

it("rejects binary, incorrectly encoded, oversize and empty sources without writing", async () => {
  const { load, list } = setup();
  const before = await list();
  for (const document of [file("坏.txt", new Uint8Array([255])), file("空.txt", ""),
    file("坏.htm", "a\0b"), file("过大.txt", "x".repeat(noteBytes + 1)),
    file("空.html", "<script>doNotInclude()</script>"), file("超深.html", "<div>".repeat(70) + "层级")])
    await expect(load(document)).rejects.toThrow();
  expect(await list()).toEqual(before);
});

const header = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE en-export SYSTEM "https://xml.evernote.com/pub/evernote-export4.dtd">';
const body = '<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note>' +
  '<div>窗边&nbsp;植物</div><div><en-todo checked="true"/>换水</div><div><en-todo/>施肥</div>' +
  '<en-media hash="test"/><en-crypt>not-in-output</en-crypt><p>末尾段落</p></en-note>';
function item(title: string, content: string, fields = "") {
  return "<note><title>" + title + "</title><content><![CDATA[" + content + "]]></content>" + fields + "</note>";
}
const first = item("北窗", body, "<created>20240405T060708Z</created><updated>20261205T030405Z</updated>" +
  "<tag>花草</tag><tag>周末</tag><tag>花草</tag><resource><data>YQ==</data></resource>");
const second = item("清单", "<en-note>下周计划</en-note>", "<created>20260230T000000Z</created>");
const exportFile = (items: string) => file("花房.ENEX", header + "<en-export>" + items + "</en-export>");

it("summarizes visible ENML before Markdown conversion and still checks the complete link on confirmation", async () => {
  const { load, list, get } = setup();
  const url = "https://example.invalid/" + "route/".repeat(32);
  const original = '<en-note><h2>展览</h2><p>查看<a href="' + url + '">地图</a>，在<strong>南门</strong>见。</p>' +
    '<pre>let a\n = 2</pre><p hidden="hidden">omit</p><style>omit</style><en-crypt>omit</en-crypt>' +
    '<table><tr><td>位置</td><td>二楼</td></tr></table><div><en-todo checked="true"/>取票</div></en-note>';
  const source = exportFile(item("参观", original));
  const before = await list();
  const review = await load(source);
  const snippet = review.preview[0].entries![0].snippet;
  expect(snippet).toContain("展览 查看地图，在南门见。 let a = 2");
  expect(snippet).toContain("位置 二楼 [x] 取票");
  expect(snippet).not.toMatch(/omit|https:|\*\*|##/);
  expect(review.warnings.join(" ")).toMatch(/加密|encrypted/i);
  const changed = exportFile(item("参观", original.replace(url, url + "other")));
  expect((await load(changed)).preview).toEqual(review.preview);
  await expect(load(changed, review.digest)).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(before);
  await load(source, review.digest);
  const note = await get((await list()).notes.find(n => n.title === "参观")!);
  expect(note.content).toContain("[地图](" + url + ")");
  expect(note.content).not.toContain("omit");
});

it("clips ENML after folding whitespace and never splits a grapheme at the preview boundary", async () => {
  const { load } = setup();
  const prefix = "图".repeat(119);
  const body = "<en-note><p>" + " ".repeat(800) + prefix + "👩<span>🏽‍💻</span>继续</p></en-note>";
  const review = await load(exportFile(item("手记", body)));
  expect(review.preview[0].entries?.[0].snippet).toBe(prefix + "…");
});

it.each(["html", "enex"])("preserves whitespace across code blocks without expanding %s paragraph gaps", async format => {
  const { load, get, list } = setup();
  const a = "\n  section A\n    left = true\n\n\n\n  section B\n\tmessage = \x60\x60\x60demo\x60\x60\x60\n\n\n";
  const b = "  demo\n\n\n\n\tend  ";
  const page = "<section><p>开始</p><br/><br/><br/><pre><code>" + a + "</code></pre>" +
    "<pre>  demo<br/><br/><br/><br/><span>\tend  </span><script>skip()</script></pre><p>结束</p></section>";
  const source = format === "html" ? file("格式.html", page) : exportFile(item("格式", "<en-note>" + page + "</en-note>"));
  const before = await list();
  const review = await load(source);
  expect(await list()).toEqual(before);
  await load(source, review.digest);
  const note = await get((await list()).notes.find(note => note.title === "格式")!);
  const fence = "\x60".repeat(3);
  expect(note.content).toBe(["开始", fence + "\x60\n" + a + "\n" + fence + "\x60",
    fence + "\n" + b + "\n" + fence, "结束"].join("\n\n"));
  const template = document.createElement("template");
  template.innerHTML = renderMarkdown(note.content);
  expect(Array.from(template.content.querySelectorAll("pre code"), node => node.textContent)).toEqual([a, b]);
});

it("keeps a whitespace-only example distinct from ordinary paragraph spacing", async () => {
  const { load } = setup();
  const blank = "  \n\n\n\t ";
  const html = "<p>甲</p><br><br><span></span><br><pre><code>" + blank + "</code></pre><p>乙</p>";
  const source = file("空白.html", html);
  const report = await load(source);
  const fence = "\x60".repeat(3);
  const expected = "甲\n\n" + fence + "\n" + blank + "\n" + fence + "\n\n乙";
  expect(report.sample?.text).toBe(expected);
  expect((await load(source, report.digest)).note?.content).toBe(expected);
});

it("converts ENML checklists and reports omitted resources, protected text and invalid dates", async () => {
  const { load, get, list } = setup();
  const source = exportFile(first + second);
  const before = await list();
  const report = await load(source);
  expect(report.preview).toMatchObject([{ title: "花房", noteCount: 2, attachmentCount: 0 }]);
  expect(report.targetNotebooks).toBeUndefined();
  expect(report.warnings).toHaveLength(4);
  expect(await list()).toEqual(before);
  await expect(load(source, report.digest, before.notebooks[0].id)).rejects.toThrow();
  await load(source, report.digest);
  const saved = await list();
  const plant = await get(saved.notes[0]);
  expect(plant).toMatchObject({ title: "北窗", tags: ["花草", "周末"], createdAt: "2024-04-05T06:07:08.000Z", updatedAt: "2026-12-05T03:04:05.000Z" });
  expect(plant.content).toContain("窗边 植物");
  expect(plant.content).toContain("- [x] 换水");
  expect(plant.content).toContain("- [ ] 施肥");
  expect(plant.content).toContain("末尾段落");
  expect(JSON.stringify(saved)).not.toMatch(/not-in-output|YQ==/);
  expect(plant.content).not.toMatch(/not-in-output|YQ==|<en-/);
  const again = await load(source);
  expect(await load(source, again.digest, undefined, "skip")).toMatchObject({ skippedNotes: 2 });
  expect(await list()).toEqual(saved);
  const added = await load(source, again.digest);
  expect(added.notebooks?.[0].id).not.toBe(plant.notebookId);
  expect(await get(plant)).toEqual(plant);
});

it.each(["html", "enex"])("reads imported %s code and quotes with the note viewer", async format => {
  const { load, list, get } = setup();
  const markup = "<blockquote><p>2026. Room<strong> 12 </strong>seats&mdash;20</p>" +
    "<p>&gt; 12 <del>old</del> ~~new~~</p></blockquote>" +
    "<p><code>\x60\x60two\x60\x60</code> then <code>\x60field\x60</code></p>" +
    "<pre><div>&copy; [[example]]</div><div style='display:none'>hidden</div><div>  &amp;copy;</div></pre>";
  const source = format === "html" ? file("记录.html", markup) : exportFile(item("记录", "<en-note>" + markup + "</en-note>"));
  const preview = await load(source);
  await load(source, preview.digest);
  const note = await get((await list()).notes.find(n => n.title === "记录")!);
  const page = document.createElement("template");
  page.innerHTML = renderNoteMarkdown(wikilinkMarkdown(note.content));
  const quote = page.content.querySelector("blockquote")!;
  expect(quote.textContent).toContain("2026. Room 12 seats—20");
  expect(quote.textContent).toContain("> 12 old ~~new~~");
  expect(quote.querySelector("del")?.textContent).toBe("old");
  expect(Array.from(page.content.querySelectorAll("code"), code => code.textContent))
    .toEqual(["\x60\x60two\x60\x60", "\x60field\x60", "© [[example]]\n  &copy;"]);
  expect(page.content.querySelector("a")).toBeNull();
});

it("converts named punctuation in a later ENML note once and preserves its checklist, tags and link", async () => {
  const { load, get, list } = setup();
  const source = exportFile(second + item("账单", "<en-note>" +
    "<div>散步&mdash;海边&hellip; &copy; 2026</div><div>&ldquo;茶&rdquo; &times; 2 &amp; 咖啡 &euro;5</div>" +
    '<div><en-todo checked="true"/>归还杯子</div><a href="https://example.invalid/caf&eacute;">&Eacute;t&eacute;</a>' +
    "</en-note>", "<tag>账单</tag>"));
  const before = await list();
  const preview = await load(source);
  expect(preview.preview).toMatchObject([{ noteCount: 2 }]);
  expect(await list()).toEqual(before);
  await load(source, preview.digest);
  const saved = await list();
  const bill = await get(saved.notes.find(note => note.title === "账单")!);
  expect(bill.tags).toEqual(["账单"]);
  expect(bill.content).toContain("散步—海边… © 2026");
  expect(bill.content).toContain("“茶” × 2 & 咖啡 €5");
  expect(bill.content).toContain("- [x] 归还杯子");
  expect(bill.content).toContain("[Été](https://example.invalid/caf%C3%A9)");
  const repeat = await load(source);
  expect(await load(source, repeat.digest, undefined, "skip")).toMatchObject({ skippedNotes: 2 });
  expect(await list()).toEqual(saved);
});

it("preserves escaped source text, literal CDATA and XML references inside ENML code", async () => {
  const { load, list, get } = setup();
  const code = "&amp;copy; &#169; &#x1F331; &apos; &quot; &lt;b&gt; &Omega; &omega; &ne; &rarr;";
  const text = "<en-note><code>" + code + "</code>" +
    "<pre><![CDATA[&nbsp; &copy; &unknown;]]></pre></en-note>";
  const content = text.replaceAll("]]>", "]]]]><![CDATA[>");
  const source = exportFile(item("摘录", content));
  const report = await load(source);
  await load(source, report.digest);
  const note = await get((await list()).notes.find(note => note.title === "摘录")!);
  expect(note.content).toBe("\x60&copy; © 🌱 ' \" <b> Ω ω ≠ →\x60\n\n\x60\x60\x60\n&nbsp; &copy; &unknown;\n\x60\x60\x60");
});

it.each(["&notreal;", "&copy", "&unknown;", "&MDASH;", "&constructor;", "<p>&mdash;"])(
  "rejects %s in a later ENML note without importing the earlier note",
  async value => {
    const { list, load } = setup();
    const before = await list();
    await expect(load(exportFile(first + item("损坏", "<en-note>" + value + "</en-note>")))).rejects.toThrow();
    expect(await list()).toEqual(before);
  },
);

it("rejects invalid XML, untrusted declarations and malformed later notes without partial imports", async () => {
  const { list, load } = setup();
  const before = await list();
  for (const invalid of [
    exportFile(""), exportFile(first + item("缺失", "<en-note><p>未关闭</en-note>")),
    exportFile(first + "<note><title>空内容</title></note>"),
    file("外部.enex", '<!DOCTYPE en-export SYSTEM "https://example.invalid/not-allowed"><en-export>' + first + "</en-export>"),
    exportFile(first + item("不支持", '<!DOCTYPE en-note [<!ENTITY a "no">]><en-note>&a;</en-note>')),
    file("损坏.enex", "<en-export>" + first), file("跳过.enex", '<feed>' + first + '</feed>'),
  ]) await expect(load(invalid)).rejects.toThrow();
  expect(await list()).toEqual(before);
});
