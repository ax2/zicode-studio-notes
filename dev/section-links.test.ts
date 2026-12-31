import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readFolder } from "./library/folder";
import { readJoplin } from "./library/joplin";

const scope = ["programming", "section-links"] as const;
const heading = "乘车须知";
const encoded = encodeURIComponent(heading);
const target = "# 开场\r\n\r\n## **乘车**须知\r\n\r\n### East Gate\r\n\r\n站台";
const link = (note: { notebookId: string; id: string }) => "zicode-note://" + note.notebookId + "/" + note.id;

beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => vi.unstubAllGlobals());

function required<T>(value: T | undefined) {
  if (value === undefined) throw new Error("Missing fixture or import capability");
  return value;
}

function file(name: string, bytes: Uint8Array) {
  const data = new Uint8Array(bytes);
  return Object.assign(new File([data], name), { arrayBuffer: async () => data.slice().buffer });
}

function md(name: string, text: string) {
  return Object.assign(file(name.slice(name.lastIndexOf("/") + 1), new TextEncoder().encode(text)), { webkitRelativePath: "路线/" + name });
}

function jex(html: boolean, withGuide = true) {
  const parent = "parent_id: " + id(1) + "\n";
  const path = ":/" + id(3);
  const guide = html
    ? '<p><a href="' + path + '#' + encoded + '">站台</a> <a href="' + path + '#east-gate">东门</a></p>'
    : "[站台](" + path + "#" + heading + ") [东门](" + path + "#east-gate)";
  return file("路线.jex", tar(item(1, 2, "路线"),
    item(3, 1, "须知\n\n" + target, parent),
    ...(withGuide ? [item(2, 1, "导览\n\n" + guide, parent + "markup_language: " + (html ? "2" : "1") + "\n")] : [])));
}

for (const format of ["folder", "jex", "html"]) {
  it.each(["first", "copies", "skip"])("links to the selected heading in " + format + " on %s import", async mode => {
    const api = createGateway(false);
    const load = (guide: boolean, digest?: string, strategy?: "skip") => format === "folder"
      ? required(api.importFolder)(...scope, [md("须知.md", target),
          ...(guide ? [md("导览.md", "[站台](须知.md#" + encoded + ") [[须知#East Gate|东门]]")] : [])], digest, strategy)
      : required(api.importExternal)(...scope, jex(format === "html", guide), digest, undefined, strategy);
    const list = async () => required((await api.list(...scope, {})).snapshot).notes;
    if (mode !== "first") await load(false, (await load(false)).digest);
    const before = await list();
    const preview = await load(true);
    expect(preview.warnings.join(" ")).not.toMatch(/链接无法转换|unsupported link|链接找不到目标|unresolved link/);
    expect(await list()).toEqual(before);
    const result = await load(true, preview.digest, mode === "skip" ? "skip" : undefined);
    expect(result.skippedNotes).toBe(mode === "skip" ? 1 : 0);
    const saved = await list();
    const guide = required(saved.find(n => n.title === "导览"));
    const station = required(saved.find(n => n.title === "须知" && before.some(b => b.id === n.id) === (mode === "skip")));
    const { note } = await api.get(...scope, guide.notebookId, guide.id);
    expect(note.content.trim()).toBe("[站台](" + link(station) + "#" + encoded + ") [东门](" + link(station) + "#east-gate)");
  });
}

it("keeps examples, malformed and missing sections intact and only follows unique real headings", async () => {
  const original = [
    "[空](A.md#) [坏](A.md#%xy) [未找到](A.md#No) [重复](A.md#Stop)",
    "[示例](A.md#Fake) ![图片](A.md#Start) [外部](https://example.invalid/A.md#Start)",
    "[越界](../A.md#Start) [查找](A.md?q#Start) [末级](A.md#End)",
    "\x60[代码](A.md#Start)\x60", "~~~", "[代码块](A.md#Start)", "~~~",
  ].join("\r\n");
  const text = "# Start\n## Stop\n## Stop\n### Stop-2\n~~~\n# Fake\n~~~\n#### End";
  const real = "[首节](A.md#Start) [[A#stop-3|第二站]] [井号](A%23B.md#Start) [本篇](#Here)";
  const source = await readFolder([md("A.md", text), md("A#B.md", "# Start"), md("索引.md", "# Here\n" + original + "\n" + real)]);
  const guide = required(source.books[0].notes.find(n => n.title === "索引"));
  expect(source.relink(guide, key => key === "路线/A.md" ? "A" : key === "路线/A#B.md" ? "B" : "Self"))
    .toBe("# Here\n" + original + "\n[首节](A#start) [第二站](A#stop-3) [井号](B#start) [本篇](Self#here)");
});

it("does not silently skip a duplicate referenced only by a section link", async () => {
  const api = createGateway(false);
  const run = (files: File[], digest?: string, strategy?: "skip") => required(api.importFolder)(...scope, files, digest, strategy);
  const files = [md("A.md", "# Stop")];
  for (let i = 0; i < 2; i++) await run(files, (await run(files)).digest);
  const batch = [...files, md("索引.md", "[去](A.md#stop)")];
  const report = await run(batch);
  expect(report.ambiguousLinks).toBe(true);
  await expect(run(batch, report.digest, "skip")).rejects.toThrow();
});

it("checks the same visible titles as the reader including literal code, aliases and escaped text", async () => {
  const long = "甲".repeat(59) + "𠮷";
  const text = [
    "# [[须知|公告]]", "## **East** \x60Gate\x60", "## 入口 \\[A\\]",
    "## 身份<span style=\"color:#123456\">核验</span>", "### " + long,
  ].join("\n");
  const refs = ["公告", "east-gate", "入口 [A]", "身份核验", long];
  const source = await readFolder([md("A.md", text), md("B.md", refs.map(label =>
    "[去](A.md#" + encodeURIComponent(label) + ")").join("\n"))]);
  const guide = required(source.books[0].notes.find(n => n.title === "B"));
  expect(source.relink(guide, () => "A")).toBe(["公告", "east-gate", "入口-a", "身份核验", "甲".repeat(59)]
    .map(label => "[去](A#" + encodeURIComponent(label) + ")").join("\n"));
});

it("does not choose the first of two equal multi-word titles or redirect a colliding slug", async () => {
  const text = "# North Gate\n## North Gate\n# East Gate\n## East-Gate";
  const links = "[重名](A.md#north-gate) [冲突](A.md#East%20Gate) [二](A.md#north-gate-2) [原名](A.md#East-Gate)";
  const source = await readFolder([md("A.md", text), md("B.md", links)]);
  const guide = required(source.books[0].notes.find(n => n.title === "B"));
  expect(source.relink(guide, () => "A")).toBe(
    "[重名](A.md#north-gate) [冲突](A.md#East%20Gate) [二](A#north-gate-2) [原名](A#east-gate-2)",
  );
  expect(source.warnings.join(" ")).toMatch(/2 个链接找不到目标|2 unresolved link/);
});

it("counts real missing Joplin destinations once and keeps IDs out of task previews", async () => {
  const path = ":/" + id(2);
  const missing = "[失效](" + path + "#无此节)";
  const main = "[导览](" + path + "#说明) " + missing + " [丢失](:/" + id(9) + "#one)";
  const library = await readJoplin(file("索引.jex", tar(
    item(1, 1, "索引\n\n" + main + "\n~~~\n" + missing + "\n~~~", "is_todo: 1\n"),
    item(2, 1, "须知\n\n## 说明"),
  )));
  expect(library.warnings.join(" ")).toMatch(/2 个链接找不到目标|2 unresolved link/);
  const guide = required(library.books[0].notes.find(n => n.title === "索引"));
  expect(guide.previewText).toContain("导览 失效 丢失");
  expect(guide.previewText).not.toContain(id(2));
  expect(library.relink(guide, key => key === id(2) ? "A" : undefined)).toContain(
    "[导览](A#" + encodeURIComponent("说明") + ") " + missing,
  );
});
