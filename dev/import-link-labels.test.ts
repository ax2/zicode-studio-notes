// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readFolder } from "./library/folder";
import { mapLinks } from "./library/links";

const scope = ["programming", "link-labels"] as const;
const label = "[核对 [[备用站]] **乘车**]";
const escaped = "[核对 \\[\\[备用站\\]\\] **乘车**]";

function md(name: string, body: string) {
  return Object.assign(new File([body], name), { webkitRelativePath: "行程/" + name });
}

function archive(text?: string) {
  const parent = "parent_id: " + id(1) + "\n";
  const rows = [item(1, 2, "行程"), item(2, 1, "目的地\n\n抵达西门。", parent), item(3, 1, "备用站\n\n误到东站。", parent)];
  if (text) rows.push(item(4, 1, "说明\n\n" + text, parent));
  return new File([new Uint8Array(tar(...rows))], "行程.jex");
}

it.each(["JEX", "folder"])("targets the outer document when importing a %s and skipping a duplicate", async kind => {
  const api = createGateway(false);
  const to = kind === "JEX" ? ":/" + id(2) : "目的地.md";
  const missing = "[缺失 [入口]](" + (kind === "JEX" ? ":/" + id(9) : "缺失.md") + ")";
  const text = [label + "(" + to + ")", "[[备用站]](" + to + ")", "[第二站 [西门]](" + to + ")", missing].join("\n");
  const run = (body?: string, digest?: string, skip?: "skip") => {
    if (kind === "JEX") return api.importExternal!(...scope, archive(body), digest, undefined, skip);
    const files = [md("目的地.md", "抵达西门。"), md("备用站.md", "误到东站。")];
    if (body) files.push(md("说明.md", body));
    return api.importFolder!(...scope, files, digest, skip);
  };
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  await run(undefined, (await run()).digest);
  const before = await list();
  const target = before.find(n => n.title === "目的地")!;
  const report = await run(text);
  expect(await list()).toEqual(before);
  if (kind === "JEX") {
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain("1");
  }
  await run(text, report.digest, "skip");
  const rows = await list();
  expect(rows).toHaveLength(before.length + 1);
  const entry = rows.find(n => n.title === "说明")!;
  const dest = "(zicode-note://" + target.notebookId + "/" + target.id + ")";
  expect((await api.get(...scope, entry.notebookId, entry.id)).note.content).toBe([
    escaped + dest, "[\\[备用站\\]]" + dest, "[第二站 \\[西门\\]]" + dest, missing,
  ].join("\n"));
});

it("uses only the explicit destination for ambiguity checks and keeps hidden examples verbatim", async () => {
  const body = [
    label + "(目的地.md)", "!" + label + "(图片.png)", "\x60" + label + "(代码.md)\x60", label + "(不在包内.md)",
  ].join("\r\n");
  const lib = await readFolder([md("说明.md", body), md("目的地.md", "1"), md("备用站.md", "2"), md("备用站.markdown", "3")]);
  const source = lib.books[0].notes.find(note => note.title === "说明")!;
  expect(lib.warnings).toEqual([]);
  const resolve = vi.fn(() => "local");
  expect(lib.relink(source, resolve)).toBe(body.replace(label + "(目的地.md)", escaped + "(local)"));
  expect(resolve.mock.calls).toEqual([["行程/目的地.md"]]);
  expect(source.content).toBe(body);
});

it("allows a later complete link after malformed input and preserves escapes and literal examples", () => {
  const start = "[broken [prefix] ( and [missing](a ";
  const middle = "[文字 [内层] \\[示例\\]](<站台 (二).md>)";
  const end = " [另一个](站台\\(一\\).md) [[备用站]]";
  const resolve = vi.fn(() => "local");
  expect(mapLinks(start + middle + end, resolve)).toBe(
    start + "[文字 \\[内层\\] \\[示例\\]](local) [另一个](local) [备用站](local)",
  );
  expect(resolve.mock.calls).toEqual([["站台 (二).md", false], ["站台(一).md", false], ["备用站", true]]);
});

it("protects image labels, code and external links from independent wiki resolution", () => {
  const sample = label + "(:/" + id(9) + ")";
  const raw = ["!" + sample, "\x60" + sample + "\x60", "~~~", sample, "~~~", label + "(https://example.invalid/)"].join("\n");
  const resolve = vi.fn((_dest: string, wiki: boolean) => wiki ? "wrong" : undefined);
  expect(mapLinks(raw, resolve)).toBe(raw);
  expect(resolve.mock.calls).toEqual([["https://example.invalid/", false]]);
});

it("keeps code inside a label opaque, including after closing a multiline span", () => {
  const code = "\x60\x60示例 \x60 ]\x60\x60";
  const prefix = "\x60示例\n[错误]\x60 ";
  const input = prefix + "[看 " + code + " [门] [[别处]]](to)";
  expect(mapLinks(input, () => "local")).toBe(prefix + "[看 " + code + " \\[门\\] \\[\\[别处\\]\\]](local)");
});

it("does not reinterpret the label of an empty or unsupported destination", () => {
  const prefix = label + "() " + label + '(<目的地.md> "注释" extra) ';
  const resolve = vi.fn(() => "local");
  expect(mapLinks(prefix + "[[正常]]", resolve)).toBe(prefix + "[正常](local)");
  expect(resolve.mock.calls).toEqual([["正常", true]]);
});

it("scans long broken labels without hiding or reinterpreting the next real link", () => {
  const prefix = "[open ".repeat(20000);
  const result = mapLinks(prefix + label + "(目的地.md)", () => "local");
  expect(result === prefix + escaped + "(local)").toBe(true);
});
