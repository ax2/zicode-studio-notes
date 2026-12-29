// @vitest-environment node
import { expect, it } from "vitest";
import { createGateway } from "./gateway";
import { readFolder } from "./library/folder";
import { mapLinks } from "./library/links";

function md(path: string, content = path) {
  return Object.assign(new File([content], path.split("/").at(-1)!), { webkitRelativePath: "旅行/" + path });
}

const files = () => [md("计划(夏)/车票(往返).md"), md("计划(夏)/周末 住宿.markdown"), md("门票(周末).MD")];
const routes = [
  ["[车票](../计划(夏)/车票(往返).md)", "车票", "计划(夏)/车票(往返).md"],
  ["[门票](../门票\\(周末\\).MD)", "门票", "门票(周末).MD"],
  ["[住宿](<../计划(夏)/周末 住宿.markdown>)", "住宿", "计划(夏)/周末 住宿.markdown"],
  ["[路线](../计划%28夏%29/周末%20住宿.markdown)", "路线", "计划(夏)/周末 住宿.markdown"],
];

it.each(["first", "skip", "copies"])("opens the right folder destination on %s import", async strategy => {
  const api = createGateway(false);
  const scope = ["programming", "paths"] as const;
  const load = (files: File[], digest?: string, skip?: "skip") => api.importFolder!(...scope, files, digest, skip);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  if (strategy !== "first") await load(files(), (await load(files())).digest);
  const before = await list();
  const input = [md("导览/入口.md", routes.map(([link]) => link).join("，")), ...files()];
  const preview = await load(input);
  expect(await list()).toEqual(before);
  const saved = await load(input.reverse(), preview.digest, strategy === "skip" ? "skip" : undefined);
  expect(saved.skippedNotes).toBe(strategy === "skip" ? 3 : 0);
  const { notes } = await list();
  const old = new Set(before.notes.map(note => note.id));
  const home = notes.find(note => note.title === "入口")!;
  const text = (await api.get(...scope, home.notebookId, home.id)).note.content;
  const selected = notes.filter(note => old.has(note.id) === (strategy === "skip"));
  expect(text).toBe(routes.map(([, name, path]) => {
    const dest = selected.find(note => note.snippet === path)!;
    return "[" + name + "](zicode-note://" + dest.notebookId + "/" + dest.id + ")";
  }).join("，"));
});

it("keeps the label and handles nested, escaped, angle-wrapped and adjacent paths", async () => {
  const path = "路线(周末(上午)).md";
  const body = "[东\\]门](" + path + ")[集合](<集合).md>) [晚](集合\\).md) [[地图]]";
  const library = await readFolder([md("地图.md"), md(path), md("集合).md"), md("入口.md", body)]);
  const home = library.books[0].notes.find(note => note.title === "入口")!;
  const refs = new Map([["旅行/" + path, "A"], ["旅行/集合).md", "B"], ["旅行/地图.md", "C"]]);
  expect(library.relink(home, key => refs.get(key))).toBe("[东\\]门](A)[集合](B) [晚](B) [地图](C)");
});

it("keeps unsupported, malformed, external and literal folder references as written", async () => {
  const ref = "[车票](车票(往返).md)";
  const text = [
    "!" + ref, "\\" + ref, "\x60" + ref + "\x60", "> ~~~", "> " + ref, "> ~~~", "    " + ref,
    "[图](../车票(往返).md) [A](https://example.invalid/车票(往返).md) [B](车票(往返).md#正文)",
    "[C](车票(往返.md) [D](<车票(往返).md) [E](<车票(往返).md>bad)",
    "[F](未匹配(往返).md) [G](车票%2(往返).md) [H](<车票(往返).md?query>)",
    "![图](<车票(往返).md>) [空]() [[不存在]]",
  ].join("\r\n");
  const library = await readFolder([md("入口.md", text), md("车票(往返).md")]);
  const home = library.books[0].notes.find(note => note.title === "入口")!;
  expect(library.relink(home, () => "changed")).toBe(text);
});

it("does not redirect a distinct filename with a leading space to the trimmed name", async () => {
  const text = "[甲]( 行程.md) [乙](< 行程.md>) [丙](%20行程.md) [丁](行程.md)";
  const library = await readFolder([md("入口.md", text), md(" 行程.md"), md("行程.md")]);
  const home = library.books[0].notes.find(note => note.title === "入口")!;
  expect(library.relink(home, key => key === "旅行/ 行程.md" ? "A" : "B")).toBe("[甲](A) [乙](A) [丙](A) [丁](B)");
});

it("recovers a valid link after unfinished destinations on the same line", () => {
  const prefix = "[缺失](".repeat(10000);
  expect(mapLinks(prefix + "[末项](车票(往返).md)", key => key === "车票(往返).md" ? "ok" : undefined))
    .toBe(prefix + "[末项](ok)");
});
