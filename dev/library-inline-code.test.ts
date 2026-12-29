// @vitest-environment node
import { expect, it } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readFolder } from "./library/folder";
import { mapLinks } from "./library/links";

const ref = "[入口](候车室.md) [[候车室|站台]]";
const resolved = "[入口](link) [站台](link)";
const rewrite = (source: string) => mapLinks(source, () => "link");
const tick = "\x60";
const pair = tick.repeat(2);
const sample = pair + " " + ref + " " + pair;

it.each([
  "单独的 " + tick + " 后面是 ",
  "独立的 " + pair + " 之后有 " + tick + ref + tick + " 和 ",
  "写出 " + tick + " 的方法\r\n下一行",
  "写出 " + tick + " 的方法\n下一行",
  "未配对 " + tick + " 后面有 " + sample + " 以及 ",
  "路径 " + tick + "C:\\temp\\" + tick + " 见 ",
  "转义 \\" + tick + "、两个反斜线 \\\\" + tick + ref + tick + " 之后 ",
  "字面量 " + tick + "[收尾" + tick + "](未成文 ",
  "换行 " + pair + " 多行\r\n" + ref + " 例子" + pair + " 结束 ",
  "内层 " + pair + " 含 " + tick + ref + " 及 " + tick.repeat(3) + ref + pair,
])("keeps the examples and resolves the live references after prefix %#", prefix => {
  expect(rewrite(prefix + ref)).toBe(prefix + resolved);
});

it.each(["\n\n", "\r\n  \r\n", "\n~~~\n示例\n~~~\n", "\n> ~~~\n> 示例\n> ~~~\n"])(
  "does not pair markers across boundary %#", boundary => {
    expect(rewrite("单个 " + tick + ref + boundary + ref + tick))
      .toBe("单个 " + tick + resolved + boundary + resolved + tick);
  },
);

it("can close on a backtick after a backslash inside code, including on the next line", () => {
  const code = pair + "[[假入口]]\r\n" + ref + "\\" + pair;
  expect(rewrite("路径 " + code + ref)).toBe("路径 " + code + resolved);
});

it("does not consume a link opener on a separate line as part of a broken destination", () => {
  const prefix = "单独 " + tick + " [残缺](目标\r\n";
  expect(rewrite(prefix + ref + ")")).toBe(prefix + resolved + ")");
});

it.each(["    缩进 " + ref, "\t示例 " + ref, "    " + tick + ref + tick])(
  "protects a multiline span containing an indented example %#", middle => {
    const code = ["行内 " + tick + ref, middle, ref + tick].join("\r\n");
    expect(rewrite(code + " 正文 " + ref)).toBe(code + " 正文 " + resolved);
  },
);

it("keeps repeated unmatched widths linear without dropping the last link", () => {
  const prefix = Array.from({ length: 900 }, (_, i) => "a " + tick.repeat(i + 1) + " ").join("");
  expect(rewrite(prefix + ref)).toBe(prefix + resolved);
});

it("keeps literal backticks in recognized Markdown destinations from starting a code span", () => {
  const target = "[资料](<资料 " + tick + ".md>)";
  expect(rewrite(target + " " + ref)).toBe("[资料](link) " + resolved);
});

it("counts ambiguity only for real wiki links following a literal marker", async () => {
  const md = (path: string, body = path) =>
    Object.assign(new File([body], path), { webkitRelativePath: "出行/" + path });
  const intro = "示例 " + sample + "\r\n\r\n单独的 " + tick + " " + ref;
  const library = await readFolder([md("候车室.md"), md("候车室.markdown"), md("指引.md", intro)]);
  expect(library.warnings).toHaveLength(1);
  expect(library.warnings[0]).toMatch(/1 个双链|Wiki links with multiple matches \(1\)/);
  const note = library.books[0].notes.find(n => n.title === "指引")!;
  expect(library.relink(note, () => "link")).toBe(intro.replace("的 " + tick + " " + ref,
    "的 " + tick + " [入口](link) [[候车室|站台]]"));
});

const scope = ["programming", "inline-links"] as const;
function jex(body?: string) {
  const parent = "parent_id: " + id(1) + "\n";
  const entries = [item(1, 2, "出行"), item(2, 1, "候车室\n\n三楼", parent)];
  if (body) entries.push(item(3, 1, "指引\n\n" + body, parent));
  return new File([new Uint8Array(tar(...entries))], "出行.jex");
}
const actual = "[候车室](:/" + id(2) + ")";
const missing = "[缺失](:/" + id(9) + ")";

it.each(["first", "skip", "copies"])("keeps real Joplin links and counts only missing prose links on %s", async mode => {
  const api = createGateway(false);
  const load = (file: File, digest?: string, strategy?: "skip") =>
    api.importExternal!(...scope, file, digest, undefined, strategy);
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  if (mode !== "first") await load(jex(), (await load(jex())).digest);
  const before = await list();
  const prefix = "文字 " + pair + " 示例 " + tick + actual + missing + tick + " 入口 ";
  const file = jex(prefix + actual + " " + missing);
  const review = await load(file);
  expect(review.warnings).toHaveLength(1);
  expect(review.warnings[0]).toContain("1");
  expect(await list()).toEqual(before);
  const result = await load(file, review.digest, mode === "skip" ? "skip" : undefined);
  expect(result.skippedNotes).toBe(mode === "skip" ? 1 : 0);
  const notes = await list();
  const origin = notes.find(n => n.title === "指引")!;
  const dest = notes.find(n => n.title === "候车室" && before.some(o => o.id === n.id) === (mode === "skip"))!;
  expect((await api.get(...scope, origin.notebookId, origin.id)).note.content)
    .toBe(prefix + "[候车室](zicode-note://" + dest.notebookId + "/" + dest.id + ") " + missing);
});

it("detects real links to a skipped ambiguous Joplin destination after an unmatched marker", async () => {
  const api = createGateway(false);
  const load = (file: File, digest?: string) => api.importExternal!(...scope, file, digest);
  for (let i = 0; i < 2; i++) await load(jex(), (await load(jex())).digest);
  const start = "未成对 " + tick + " " + pair + actual + pair;
  expect((await load(jex(start))).ambiguousLinks).toBeFalsy();
  expect((await load(jex(start + " 真入口 " + actual))).ambiguousLinks).toBe(true);
});
