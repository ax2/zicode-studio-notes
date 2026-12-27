// @vitest-environment node
import { expect, it } from "vitest";
import { createGateway } from "./gateway";
import { readFolder } from "./library/folder";

const scope = ["programming", "folder-links"] as const;
function md(path: string, body = path) {
  return Object.assign(new File([body], path.split("/").at(-1)!), { webkitRelativePath: "冬季旅行/" + path });
}

const targets = () => [
  md("行程.md", "根目录"),
  md("苏州/行程.md", "平江路"),
  md("苏州/行程.markdown", "山塘街"),
];

it("protects literal wiki labels when linking imported notes without changing ordinary Markdown labels", async () => {
  const body = "[[行程_A_B]] [[行程_A_B|取_票_点]] [**原样**](行程_A_B.md) \x60[[行程_A_B]]\x60";
  const source = await readFolder([md("入口.md", body), md("行程_A_B.md")]);
  const note = source.books[0].notes.find(note => note.title === "入口")!;
  expect(source.relink(note, () => "local"))
    .toBe("[行程\\_A\\_B](local) [取\\_票\\_点](local) [**原样**](local) \x60[[行程_A_B]]\x60");
  expect(note.content).toBe(body);
});

it.each(["first", "copies", "skip"])("retains an ambiguous sibling link on %s import", async strategy => {
  const api = createGateway(false);
  const run = (files: File[], confirmed?: string, skip?: "skip") => api.importFolder!(...scope, files, confirmed, skip);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  if (strategy !== "first") {
    const files = targets();
    await run(files, (await run(files)).digest);
  }
  const before = await list();
  const original = "[[行程|同组路线]]";
  const body = original + "\n[甲](行程.md) [[行程.markdown|乙]] [[../行程|根目录]]";
  const files = [...targets(), md("苏州/出发.md", body)];
  const preview = await run(files);
  expect(await list()).toEqual(before);
  expect(preview.warnings).toHaveLength(1);
  expect(preview.warnings[0]).toMatch(/1 个双链|Wiki links with multiple matches \(1\)/);
  expect(preview.ambiguousLinks).toBeFalsy();
  const result = await run(files.reverse(), preview.digest, strategy === "skip" ? "skip" : undefined);
  expect(result.skippedNotes).toBe(strategy === "skip" ? 3 : 0);
  const all = (await list()).notes;
  const old = new Set(before.notes.map(note => note.id));
  const selected = all.filter(note => old.has(note.id) === (strategy === "skip"));
  const source = all.find(n => n.title === "出发")!;
  const text = (await api.get(...scope, source.notebookId, source.id)).note.content;
  const link = (name: string) => {
    const target = selected.find(note => note.snippet === name)!;
    return "zicode-note://" + target.notebookId + "/" + target.id;
  };
  expect(text).toBe(original + "\n[甲](" + link("平江路") + ") [乙](" + link("山塘街") + ") [根目录](" + link("根目录") + ")");
  expect(all.filter(note => old.has(note.id))).toEqual(before.notes);
});

it("only warns for ambiguous references in Markdown prose", async () => {
  const unchanged = [
    "[[行程|同组路线]] [[行程]]", "\\[[行程]] ![[行程]] ![照片](行程.md)", "\x60[[行程]]\x60",
    "~~~", "[[行程]]", "~~~", "    [[行程]]", "[[没有记录]] [外部](../../行程.md)",
  ].join("\n");
  const source = await readFolder([...targets(), md("苏州/出发.md", unchanged)]);
  const note = source.books.flatMap(book => book.notes).find(n => n.title === "出发")!;
  expect(source.warnings).toHaveLength(1);
  expect(source.warnings[0]).toMatch(/2 个双链|Wiki links with multiple matches \(2\)/);
  expect(source.relink(note, () => "changed")).toBe(unchanged);
});

it("resolves explicit filenames and unambiguous paths without falling back on ambiguous basenames", async () => {
  const source = await readFolder([
    md("苏州/路线.md"), md("杭州/路线.md"), md("杭州/西 湖.markdown"), md("浙北/湖畔.md"),
    md("上海/索引.md", "[[路线]] [[苏州/路线.md|东门]] [[冬季旅行/杭州/路线]] [[西%20湖.markdown]] [[湖畔]] [[./湖畔]]"),
  ]);
  const note = source.books.flatMap(book => book.notes).find(n => n.title === "索引")!;
  const changed = source.relink(note, key => key.replace("冬季旅行/", ""));
  expect(changed).toBe("[[路线]] [东门](苏州/路线.md) [冬季旅行/杭州/路线](杭州/路线.md) [西%20湖.markdown](杭州/西 湖.markdown) [湖畔](浙北/湖畔.md) [[./湖畔]]");
  expect(source.warnings).toHaveLength(1);
});
