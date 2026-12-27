import { webcrypto } from "node:crypto";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NoteFieldError } from "../src/note-text";
import { localizeNotesHostError } from "../src/notesStore";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";

const locale = getLocale();
const scope = ["programming", "field-limits"] as const;
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
  setLocale(locale);
  vi.unstubAllGlobals();
});

function file(name: string, body: string | Uint8Array) {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
  return Object.assign(new File([bytes], name), { arrayBuffer: async () => bytes.slice().buffer });
}

function enex(title: string, tags: string[]) {
  const content = "<content><![CDATA[<en-note>正文样本</en-note>]]></content>";
  const second = "<note><title>" + title + "</title>" + content + tags.map(t => "<tag>" + t + "</tag>").join("") + "</note>";
  return file("散步.enex", "<en-export><note><title>第一篇</title>" + content + "</note>" + second + "</en-export>");
}

function jex(title: string, tags: string[]) {
  return file("散步.jex", tar(item(1, 2, "手册"), item(2, 1, "第一篇\n\n完整", "parent_id: " + id(1) + "\n"),
    item(3, 1, title + "\n\n正文样本", "parent_id: " + id(1) + "\n"), ...tags.flatMap((name, i) => [
      item(4 + i, 5, name), item(100 + i, 6, "", "note_id: " + id(3) + "\ntag_id: " + id(4 + i) + "\n"),
    ])));
}

const tags = Array.from({ length: 21 }, (_, index) => "标签样本" + index);
const title = "晨间观察$1{limit}";
const long = title + "🌻".repeat(201) + "标题末尾";

async function rejection(action: Promise<unknown>, name: string, field: RegExp) {
  const error = await action.then(() => undefined, reason => reason);
  expect(error).toBeInstanceOf(NoteFieldError);
  const { message } = localizeNotesHostError(error);
  expect(message).toContain(name);
  expect(message).toMatch(field);
  expect(message).not.toMatch(/正文样本|标签样本|标题末尾|目录名|[\ud800-\udfff]|\u202e/u);
  expect(message.length).toBeLessThan(162);
}

for (const [format, archive] of [["ENEX", enex], ["JEX", jex]] as const) {
  it.each(["zh-CN", "en"] as const)("identifies invalid " + format + " fields without partial writes in %s", async lang => {
    setLocale(lang);
    const zh = lang === "zh-CN";
    const api = createGateway(false);
    const list = async () => (await api.list(...scope, {})).snapshot!;
    const load = (file: File, digest?: string) => api.importExternal!(...scope, file, digest);
    const before = await list();
    await rejection(load(archive(title, tags)), title, zh ? /20 个标签/ : /20 tags/);
    await rejection(load(archive(title, ["标签样本" + "🌻".repeat(61)])), title, zh ? /64 个字符/ : /64 characters/);
    await rejection(load(archive(long, [])), title, zh ? /标题.*200 个字符/ : /title.*200 characters/i);
    expect(await list()).toEqual(before);
    const valid = archive("🌻".repeat(200), [...tags.slice(0, 19), "🌻".repeat(64)]);
    const review = await load(valid);
    expect(await list()).toEqual(before);
    await load(valid, review.digest);
    const { notes } = await list();
    const saved = notes.find(note => note.title === "🌻".repeat(200))!;
    expect(saved.tags).toHaveLength(20);
    expect(saved.tags).toContain("🌻".repeat(64));
    expect(notes).toHaveLength(before.notes.length + 2);
  });
}

it("keeps title excerpts safe for HTML and Markdown folders", async () => {
  const api = createGateway(false);
  const source = file("短文件名.html", "<title>C:\\目录名\\清晨\u202e" + long + "</title><p>正文样本</p>");
  await rejection(api.importExternal!(...scope, source), "清晨", /200/);
  const name = "长路径" + "月".repeat(198) + ".md";
  const md = Object.assign(file(name, "正文样本"), { webkitRelativePath: "目录名/" + name });
  await rejection(api.importFolder!(...scope, [md]), "长路径", /200/);
});

it("keeps format errors distinct from field limits", async () => {
  const api = createGateway(false);
  await expect(api.importExternal!(...scope, file("截断.enex", "<en-export>"))).rejects.toThrow("XML");
  await expect(api.importExternal!(...scope, file("截断.jex", "no"))).rejects.toThrow(/笔记库|library/i);
});
