// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { mapLinks } from "./library/links";
import { noteBytes } from "./library/model";

const scope = ["programming", "library-sandbox"] as const;
const id = (i: number) => i.toString(16).padStart(32, "0");
type Member = [path: string, data: string | Uint8Array, type?: string];

function tar(...members: Member[]) {
  const parts: Uint8Array[] = [];
  for (const [name, content, kind = "0"] of members) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name);
    header.write(data.length.toString(8).padStart(11, "0"), 124);
    header.fill(32, 148, 156);
    header.write(kind, 156);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
    parts.push(header, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

function item(key: number, type: number, display: string, properties = ""): Member {
  return [id(key) + ".md", (display && display + "\r\n\r\n") + "id: " + id(key) + "\r\n" + properties + "type_: " + type + "\r\n"];
}
const archive = (data: Uint8Array) => new File([new Uint8Array(data)], "资料.JEX");
const sample = [
  item(2, 2, "小巷", "parent_id: " + id(1) + "\n"),
  item(1, 2, "江南"),
  item(3, 1, "索引\n\nid: 示例\n\ntype_: 正文\n\n[路线](:/" + id(4) + ")\n![图片](:/" + id(8) + ")", "parent_id: " + id(1) + "\n"),
  item(4, 1, "平江路\n\n从石桥向南走。\n", "parent_id: " + id(2) + "\nuser_created_time: 2025-04-01T08:00:00Z\nupdated_time: 2026-01-05T08:33:11Z\ndeleted_time: 1970-01-01T00:00:00Z\n"),
  item(5, 6, "", "note_id: " + id(4) + "\ntag_id: " + id(6) + "\n"),
  item(6, 5, "周末"),
] satisfies Member[];

function markdown(path: string, data: string | Uint8Array = path) {
  const file = new File([typeof data === "string" ? data : new Uint8Array(data)], path.split("/").at(-1)!);
  return Object.defineProperty(file, "webkitRelativePath", { value: path });
}

function setup() {
  const api = createGateway(false);
  return {
    api,
    list: async () => (await api.list(...scope, {})).snapshot!,
    note: async (row: { notebookId: string; id: string }) => (await api.get(...scope, row.notebookId, row.id)).note,
    jex: (file: File, digest?: string, strategy?: "skip") => api.importExternal!(...scope, file, digest, undefined, strategy),
    folder: (files: File[], digest?: string, strategy?: "skip") => api.importFolder!(...scope, files, digest, strategy),
  };
}

it("previews JEX without mutation and retains the hierarchy, body, links, dates and tags on confirmation", async () => {
  const { list, jex, note } = setup();
  const before = await list();
  const file = archive(tar(...sample,
    ["resources/", "", "5"], ["resources/" + id(8) + ".png", new Uint8Array([0, 255])],
    item(8, 4, "图片"), item(9, 1, "加密", "encryption_applied: 1\n"),
    item(10, 1, "锁定", "is_locked: 1\n"), item(11, 1, "删除", "deleted_time: 12345\n"), item(12, 13, "")));
  const preview = await jex(file);
  expect(preview.warnings).toHaveLength(3);
  expect(preview.preview.map(b => b.noteCount)).toEqual([1, 1]);
  expect(await list()).toEqual(before);
  const { notebooks } = await jex(file, preview.digest);
  expect(notebooks).toHaveLength(2);
  expect(notebooks![0]).toMatchObject({ title: "小巷", parentId: notebooks![1].id });
  expect(notebooks![1].id).not.toBe(id(1));
  const library = await list();
  expect(library.notes).toHaveLength(3);
  const route = await note(library.notes.find(n => n.title === "平江路")!);
  expect(route).toMatchObject({
    notebookId: notebooks![0].id, content: "从石桥向南走。\n", tags: ["周末"],
    createdAt: "2025-04-01T08:00:00.000Z", updatedAt: "2026-01-05T08:33:11.000Z",
  });
  const index = await note(library.notes.find(n => n.title === "索引")!);
  expect(index.content).toBe("id: 示例\n\ntype_: 正文\n\n[路线](zicode-note://" +
    route.notebookId + "/" + route.id + ")\n![图片](:/" + id(8) + ")");
  expect((await note(before.notes[0])).version).toBe(before.notes[0].version);
});

it("skips an entire duplicate tree, reuses skipped destinations, and separately links fresh copies", async () => {
  const { jex, list, note } = setup();
  const file = archive(tar(...sample));
  await jex(file, (await jex(file)).digest);
  const first = await list();
  const target = first.notes.find(n => n.title === "平江路")!;
  const again = await jex(file);
  expect(again.preview[0].conflicts?.[0]).toMatchObject({ sameTitle: true, sameContent: true, existingNotebook: "江南 / 小巷" });
  expect(await jex(file, again.digest, "skip")).toMatchObject({ skippedNotes: 2, notebooks: [] });
  expect(await list()).toEqual(first);
  const extra = archive(tar(...sample, item(7, 1, "新增\n\n[开头](:/" + id(4) + ")", "parent_id: " + id(1) + "\n")));
  const fresh = await jex(extra, (await jex(extra)).digest, "skip");
  expect(fresh.notebooks).toHaveLength(1);
  expect((await note((await list()).notes[0])).content).toBe("[开头](zicode-note://" + target.notebookId + "/" + target.id + ")");
  const copy = await jex(file, (await jex(file)).digest);
  const copied = (await list()).notes.filter(n => copy.notebooks?.some(book => book.id === n.notebookId));
  const newTarget = copied.find(n => n.title === "平江路")!;
  expect(newTarget.id).not.toBe(target.id);
  expect((await note(copied.find(n => n.title === "索引")!)).content).toContain(newTarget.notebookId + "/" + newTarget.id);
});

it.each(["JEX", "Markdown"])("links skipped %s targets by exact content regardless of order and blocks ambiguous links", async format => {
  const { api, folder, jex, list, note } = setup();
  const load = (body: string, linked = false, digest?: string, skip?: "skip") => {
    const files = [markdown("集市/花市.md", body)];
    const members = [item(1, 2, "集市"), item(2, 1, "花市\n\n" + body, "parent_id: " + id(1) + "\n")];
    if (linked) {
      files.push(markdown("集市/约定.md", "[见面](花市.md)"));
      members.push(item(3, 1, "约定\n\n[见面](:/" + id(2) + ")", "parent_id: " + id(1) + "\n"));
    }
    return format === "JEX" ? jex(archive(tar(...members)), digest, skip) : folder(files, digest, skip);
  };
  const add = async (body: string) => {
    await load(body, false, (await load(body)).digest);
    return note((await list()).notes[0]);
  };
  const east = await add("东门见");
  const west = await add("西门见");
  const review = await load("东门见", true);
  expect(review.preview[0].conflicts?.[0]).toMatchObject({ sameTitle: true, sameContent: true });
  const ambiguous = await load("南门见", true);
  expect(ambiguous.ambiguousLinks).toBe(true);
  expect(ambiguous.preview[0].conflicts?.[0]).toMatchObject({ candidateCount: 2 });
  const before = await list();
  await expect(load("南门见", true, ambiguous.digest, "skip")).rejects.toThrow();
  expect(await list()).toEqual(before);

  // A second identical destination invalidates an earlier unique match.
  const other = await add("东门见");
  await expect(load("东门见", true, review.digest, "skip")).rejects.toMatchObject({ code: "invalid_parameters" });
  const repeated = await load("东门见", true);
  expect(repeated.ambiguousLinks).toBe(true);
  // Skipping everything is still a safe no-op when no new link needs a destination.
  const only = await load("东门见");
  expect(only.ambiguousLinks).toBeFalsy();
  expect((await load("东门见", false, only.digest, "skip")).skippedNotes).toBe(1);
  await api.delete(...scope, other);
  const current = await load("东门见", true);
  expect((await load("东门见", true, current.digest, "skip")).skippedNotes).toBe(1);
  const linked = await note((await list()).notes[0]);
  expect(linked.content).toBe("[见面](zicode-note://" + east.notebookId + "/" + east.id + ")");
  expect(await note(east)).toEqual(east);
  expect(await note(west)).toEqual(west);
  const copies = await load("南门见", true, (await load("南门见", true)).digest);
  const rows = (await list()).notes.filter(row => row.notebookId === copies.notebooks![0].id);
  const target = rows.find(n => n.title === "花市")!;
  expect((await note(rows.find(n => n.title === "约定")!)).content).toContain(target.notebookId + "/" + target.id);
});

it("reports orphaned notebooks, unfiled notes and unresolved links, and rejects empty libraries", async () => {
  const { jex } = setup();
  const file = archive(tar(item(2, 2, "孤立", "parent_id: " + id(9) + "\n"),
    item(1, 1, "散页\n\n[遗失](:/" + id(8) + ")", "parent_id: " + id(3) + "\n")));
  const report = await jex(file);
  expect(report.warnings).toHaveLength(2);
  expect(report.preview[1]).toMatchObject({ title: "Joplin", noteCount: 1 });
  await expect(jex(archive(tar(item(9, 1, "锁定", "is_locked: 1\n"))))).rejects.toThrow();
  await expect(jex(new File(["a"], "test.tar"))).rejects.toThrow();
});

it("rejects unsafe, corrupt, ambiguous, or excessive archives without partial writes", async () => {
  const { jex, list } = setup();
  const before = await list();
  const valid = tar(...sample);
  const checksum = valid.slice().map((byte, i) => i === 0 ? 255 : byte);
  const bad = [
    checksum, valid.subarray(0, -512), valid.subarray(0, -1), Buffer.concat([valid, valid]),
    tar(...sample, ["resources/../x", "a"]), tar(...sample, ["link", "target", "2"]),
    tar(...sample, sample[0]), tar(...sample, [id(7) + ".md", new Uint8Array([0xff])]),
    tar(...sample, [id(7) + ".md", "id: " + id(1) + "\ntype_: 2"]),
    tar(...sample, item(7, 2, "环", "parent_id: " + id(7) + "\n")),
    tar(...sample, item(7, 1, "大笔记\n\n" + "x".repeat(noteBytes + 1))),
  ];
  for (const input of bad) await expect(jex(archive(input), "stale")).rejects.toThrow();
  for (const input of bad) await expect(jex(archive(input))).rejects.toThrow();
  expect(await list()).toEqual(before);
});

it("imports only visible Markdown, preserves Studio tags and resolves relative, wiki and ambiguous targets", async () => {
  const { folder, list, note } = setup();
  const hidden = markdown("日记/.obsidian/private.md", "隐藏数据");
  const ignored = markdown("日记/photo.png", new Uint8Array([255]));
  const reads = [hidden, ignored].map(file => vi.spyOn(file, "arrayBuffer"));
  const source = [
    markdown("日记/苏州/首页.md", "[路线](../杭州/西%20湖.MD)\n[[杭州/西 湖|湖畔]]\n[[雨天]]\n[[下午]]\n[原文](../../外部.md)"),
    markdown("日记/杭州/西 湖.MD", '---\ntitle: "断桥"\ntags: ["雨,雾","旅途"]\n---\n景色'),
    markdown("日记/杭州/雨天.md"), markdown("日记/苏州/雨天.markdown"),
    markdown("日记/杭州/下午.md"), markdown("日记/绍兴/下午.md"), hidden, ignored,
  ];
  const review = await folder(source);
  expect(review.warnings).toHaveLength(2);
  expect(review.warnings[1]).toMatch(/1 个双链|Wiki links with multiple matches \(1\)/);
  expect(review.preview).toHaveLength(4);
  await folder(source.reverse(), review.digest);
  for (const read of reads) expect(read).not.toHaveBeenCalled();
  const { notes } = await list();
  expect(notes).toHaveLength(7);
  const target = await note(notes.find(n => n.title === "断桥")!);
  expect(target).toMatchObject({ content: "景色", tags: ["雨,雾", "旅途"] });
  const home = await note(notes.find(n => n.title === "首页")!);
  const local = notes.find(n => n.notebookId === home.notebookId && n.title === "雨天")!;
  const url = "zicode-note://" + target.notebookId + "/" + target.id;
  expect(home.content).toBe("[路线](" + url + ")\n[湖畔](" + url + ")\n[雨天](zicode-note://" +
    local.notebookId + "/" + local.id + ")\n[[下午]]\n[原文](../../外部.md)");
});

it("never rewrites escaped references, images, literal destinations or Markdown code examples", () => {
  const text = "\\[x](abc)\n\\[[x]]\n![图](abc)\n![[图片]]\n](abc)\n\t[[x]]\n" +
    "\x60[[x]]\x60\n~~~md\n[x](abc)\n~~~\n\x60\x60\x60\n[[x]]\n\x60\x60\x60";
  expect(mapLinks(text, () => "changed")).toBe(text);
});

it("rejects stale source, a new duplicate and a changed target version, while unrelated edits are harmless", async () => {
  const { api, folder, list, note } = setup();
  const files = [markdown("甲/样例.md", "相同正文")];
  const preview = await folder(files);
  await expect(folder([markdown("甲/样例.md", "改变")], preview.digest)).rejects.toMatchObject({ code: "invalid_parameters" });
  const original = await note((await list()).notes[0]);
  await api.save(...scope, { ...original, content: "其他改动" });
  await folder(files, preview.digest);
  const copy = await note((await list()).notes[0]);
  await expect(folder(files, preview.digest)).rejects.toMatchObject({ code: "invalid_parameters" });
  const again = await folder(files);
  await api.save(...scope, { ...copy, tags: ["修正"] });
  const before = await list();
  await expect(folder(files, again.digest, "skip")).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(before);
  const renamed = await folder([markdown("乙/另一个标题.md", copy.content)]);
  expect(renamed.preview[0].conflicts?.[0]).toMatchObject({ sameTitle: false, sameContent: true });
});

it("rejects invalid folder members, duplicate paths, oversize inputs and failures after a good file", async () => {
  const { folder, list } = setup();
  const good = markdown("库/a.md");
  const before = await list();
  for (const file of [good, markdown("库/b.md", new Uint8Array([255])), markdown("库/../x.md"),
    markdown("库/其他\\x.md"), markdown("外部/b.md"), markdown("库/b.md", "x".repeat(noteBytes + 1)),
    markdown("库/" + "下级/".repeat(32) + "x.md")]) {
    await expect(folder([good, file])).rejects.toThrow();
  }
  await expect(folder([markdown("库/空.txt")])).rejects.toThrow();
  await expect(folder(Array(4097).fill(good))).rejects.toThrow();
  const tooBig = ["a", "b", "c", "d"].map(name => markdown("库/" + name + ".md", name.repeat(noteBytes)));
  const report = await folder(tooBig);
  await expect(folder(tooBig, report.digest)).rejects.toThrow();
  expect(await list()).toEqual(before);
});
