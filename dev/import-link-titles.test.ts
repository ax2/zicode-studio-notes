// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { mapLinks } from "./library/links";

const scope = ["programming", "link-titles"] as const;

function md(name: string, body: string) {
  return Object.assign(new File([body], name), { webkitRelativePath: "行程/" + name });
}

function archive(text?: string) {
  const parent = "parent_id: " + id(1) + "\n";
  const rows = [item(1, 2, "行程"), item(2, 1, "目的地\n\n抵达西门。", parent), item(3, 1, "备用站\n\n误到东站。", parent)];
  if (text) rows.push(item(4, 1, "说明\n\n" + text, parent));
  return new File([new Uint8Array(tar(...rows))], "行程.jex");
}

it.each([
  ['西站.md "去程"', ' "去程"'],
  ["西站.md '检票大厅'", " '检票大厅'"],
  ["西站.md (进站)", " (进站)"],
  ['<西站.md>  "上午 (二层)"  ', '  "上午 (二层)"  '],
  ['西站.md\t"请走 ) 口"', '\t"请走 ) 口"'],
  ['西站.md "车票 \\"西侧\\""', ' "车票 \\"西侧\\""'],
])("uses the filename and retains the exact title suffix of %s", (address, suffix) => {
  const seen = vi.fn((key: string) => key === "西站.md" ? "local" : undefined);
  expect(mapLinks("[核对 [票]](" + address + ") [前站](西站.md)", seen))
    .toBe("[核对 \\[票\\]](local" + suffix + ") [前站](local)");
  expect(seen.mock.calls).toEqual([["西站.md", false], ["西站.md", false]]);
});

it("keeps filenames with literal spaces or parentheses and protects hidden and missing titles", () => {
  const raw = '[不改](西站.md "说明")';
  const prefix = '!' + raw + " \x60" + raw + "\x60 " + raw + '\n[残缺](甲.md "未结束) ';
  const text = '[二](<候车室 (.md> "候车 (站内)") [三](站台 (三).md "楼下")';
  const match = (name: string) => name === "候车室 (.md" || name === "站台 (三).md" ? "local" : undefined;
  expect(mapLinks(prefix + text, match)).toBe(prefix + '[二](local "候车 (站内)") [三](local "楼下")');
});

it("ignores a stray address opener without swallowing a real link or its title", () => {
  const text = '](未知 "看 [站点](西站.md)") 和 (<文字 [车票](西站.md)>) [车次](西站.md "说明")';
  expect(mapLinks(text, name => name === "西站.md" ? "local" : undefined)).toBe(text.replaceAll("西站.md", "local"));
});

it("preserves empty titles, literal paths and following links after a malformed quoted title", () => {
  const text = '[暂存](西站.md "缺失) [同名](前 (东).md "") [站点](西站.md (行李\\(寄存\\)))';
  expect(mapLinks(text, name => name === "前 (东).md" || name === "西站.md" ? "local" : undefined))
    .toBe('[暂存](西站.md "缺失) [同名](local "") [站点](local (行李\\(寄存\\)))');
});

it.each(["JEX", "folder"])("preserves quoted titles and reuses skipped %s targets", async kind => {
  const api = createGateway(false);
  const to = kind === "JEX" ? ":/" + id(2) : "目的地.md";
  const missing = '[失效](' + (kind === "JEX" ? ":/" + id(9) : "缺失.md") + ' "补发")';
  const tail = "\n" + missing + "\n\x60" + missing + "\x60\n!" + missing;
  const body = '[车次](' + to + ' "去程") [站台](<' + to + "> '候车')" + tail;
  const load = (text?: string, digest?: string, skip?: "skip") => {
    if (kind === "JEX") return api.importExternal!(...scope, archive(text), digest, undefined, skip);
    const files = [md("目的地.md", "抵达西门。")];
    if (text) files.push(md("说明.md", text));
    return api.importFolder!(...scope, files, digest, skip);
  };
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  await load(undefined, (await load()).digest);
  const before = await list();
  const review = await load(body);
  expect(await list()).toEqual(before);
  if (kind === "JEX") {
    expect(review.warnings).toHaveLength(1);
    expect(review.warnings[0]).toContain("1");
  }
  await load(body, review.digest, "skip");
  const notes = await list();
  const target = before.find(n => n.title === "目的地")!;
  const origin = notes.find(n => n.title === "说明")!;
  const url = "zicode-note://" + target.notebookId + "/" + target.id;
  expect(notes).toHaveLength(before.length + 1);
  expect((await api.get(...scope, origin.notebookId, origin.id)).note.content)
    .toBe('[车次](' + url + ' "去程") [站台](' + url + " '候车')" + tail);
});
