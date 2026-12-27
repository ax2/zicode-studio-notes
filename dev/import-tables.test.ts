import { webcrypto } from "node:crypto";
import { renderMarkdown } from "@zicode/studio-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readHtml } from "./library/markup";

const scope = ["programming", "table-import"] as const;
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => vi.unstubAllGlobals());

const timetable = [
  "<table><caption>周末接驳安排</caption>",
  "<thead><tr><th>车次</th><th>东门</th><th>西门</th><th>备注</th></tr></thead>",
  "<tbody><tr><td>清晨</td><td></td><td>07:35</td><td>带水 | 防晒</td></tr>",
  "<tr><td>午后</td><td>14:10</td><td></td><td>提前<br/>五分钟</td></tr></tbody></table>",
].join("\n");

function source(extension: string, html: string) {
  const bytes = extension === "jex" ? new Uint8Array(tar(
    item(1, 2, "周末"),
    item(2, 1, "班车\n\n" + html, "parent_id: " + id(1) + "\nmarkup_language: 2\n"),
    item(3, 1, "候车室\n\n北门", "parent_id: " + id(1) + "\n"),
  )) : new TextEncoder().encode(extension === "html" ? "<title>班车</title>" + html :
    "<en-export><note><title>班车</title><content><![CDATA[<en-note>" + html + "</en-note>]]></content></note></en-export>");
  return Object.assign(new File([bytes], "周末." + extension), { arrayBuffer: async () => bytes.slice().buffer });
}

function preview(content: string) {
  const page = document.createElement("template");
  page.innerHTML = renderMarkdown(content);
  return page.content;
}

function rows(page: DocumentFragment, group = "tbody") {
  return Array.from(page.querySelectorAll(group + " tr"), row => Array.from(row.children, cell => cell.textContent));
}

async function importFile(extension: string, html: string) {
  const api = createGateway(false);
  const list = async () => (await api.list(...scope, {})).snapshot!.notes;
  const before = await list();
  const file = source(extension, html);
  const review = await api.importExternal!(...scope, file);
  expect(await list()).toEqual(before);
  await api.importExternal!(...scope, file, review.digest);
  const notes = await list();
  const entry = notes.find(n => n.title === "班车")!;
  const { note } = await api.get(...scope, entry.notebookId, entry.id);
  return { notes, content: note.content, warnings: review.warnings.join(" ") };
}

it.each(["html", "enex", "jex"])("keeps empty columns and inline text from %s through preview and confirmation", async extension => {
  const { content, warnings } = await importFile(extension, "<p>往返</p>" + timetable + "<p>提前到场。</p>");
  expect(content).toContain("| 清晨 |  | 07:35 | 带水 \\| 防晒 |");
  const page = preview(content);
  expect(rows(page, "thead")).toEqual([["车次", "东门", "西门", "备注"]]);
  expect(rows(page)).toEqual([["清晨", "", "07:35", "带水 | 防晒"], ["午后", "14:10", "", "提前五分钟"]]);
  expect(page.querySelector("td br")).not.toBeNull();
  expect(page.textContent).toMatch(/往返.*周末接驳安排.*车次.*五分钟.*提前到场。/s);
  expect(warnings).not.toMatch(/合并单元格|merged cells/i);
});

it("keeps headerless data rows, empty cells on either edge and single-column tables", () => {
  const content = readHtml("<table><tr><td></td><td>甲</td></tr><tr><td>乙</td></tr><tr><td></td></tr></table>" +
    "<table><tr><td>丙</td></tr></table>").content;
  expect(rows(preview(content), "thead")).toEqual([["", ""], [""]]);
  expect(rows(preview(content))).toEqual([["", "甲"], ["乙", ""], ["", ""], ["丙"]]);
});

it("preserves empty space between lines and keeps later columns in place after hidden cells", () => {
  const html = '<table><thead><tr><td>一</td><td>二</td><td>三</td></tr></thead>' +
    '<tr><th>甲</th><td aria-hidden="true">忽略</td><td>准备<br><br>出发</td></tr></table>';
  const page = preview(readHtml(html).content);
  expect(rows(page, "thead")).toEqual([["一", "二", "三"]]);
  expect(rows(page)).toEqual([["甲", "", "准备出发"]]);
  expect(page.querySelectorAll("td br")).toHaveLength(2);
});

it("preserves links, escaped punctuation, literal breaks and text without importing active elements", () => {
  const table = "<table><tr><td><b>重点</b> \\| &lt;br&gt;</td><td><a href='https://example.invalid/a|b'>东|西</a></td>" +
    "<td><code>x|y</code></td><td><script>never</script><img src='https://example.invalid/skip.png' alt='图'></td></tr>" +
    "<tr hidden><td>secret</td></tr></table>";
  const result = readHtml(table);
  const page = preview(result.content);
  expect(rows(page)[0].slice(0, 3)).toEqual(["重点 \\| <br>", "东|西", "x|y"]);
  expect(page.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/a%7Cb");
  expect(page.querySelector("strong")?.textContent).toBe("重点");
  expect(page.querySelector("img, script, br")).toBeNull();
  expect(result.content).not.toMatch(/secret|never|skip\.png/);
  expect(result.media).toBe(1);
});

it("relinks Joplin destinations in a cell containing a pipe", async () => {
  const html = '<table><tr><td><a href=":/' + id(3) + '">北门 | 候车室</a></td></tr></table>';
  const { content, notes } = await importFile("jex", html);
  const target = notes.find(n => n.title === "候车室")!;
  expect(content).toContain("[北门 \\| 候车室](zicode-note://" + target.notebookId + "/" + target.id + ")");
  expect(rows(preview(content))[0]).toHaveLength(1);
});

it.each(["html", "enex", "jex"])("warns before flattening %s spans and nested tables", async extension => {
  const html = '<table><tbody><tr><td rowspan="2">东</td><td colspan="2">周末</td></tr>' +
    '<tr><td>07:15</td><td><table><tr><td>甲</td><td>乙</td></tr></table></td></tr></tbody></table>';
  const { content, warnings } = await importFile(extension, html);
  expect(warnings).toMatch(/合并单元格|merged cells/i);
  const page = preview(content);
  expect(rows(page)).toEqual([["东", "周末", ""], ["", "07:15", expect.stringMatching(/甲.+乙/)]]);
});

it("limits row spans to their group and treats zero as the remaining rows", () => {
  const html = '<table><tbody><tr><td rowspan="0">甲</td><td>乙</td></tr><tr><td>丙</td></tr></tbody>' +
    '<tbody><tr><td rowspan="999999999">丁</td><td>戊</td></tr></tbody></table>';
  expect(rows(preview(readHtml(html).content))).toEqual([["甲", "乙"], ["", "丙"], ["丁", "戊"]]);
});

it("refuses excessive expansion before creating any notes, including across multiple tables", async () => {
  const api = createGateway(false);
  const before = await api.list(...scope, {});
  const huge = (n: number) => '<table><tr><td colspan="' + n + '">班车</td></tr></table>';
  for (const html of [huge(999999999), huge(12_000).repeat(3), "<table><tr><td colspan='500'>甲</td></tr>" +
    "<tr><td>乙</td></tr>".repeat(100) + "</table>"]) {
    await expect(api.importExternal!(...scope, source("html", html))).rejects.toThrow(/上限|限制|limits/);
  }
  expect(await api.list(...scope, {})).toEqual(before);
});
