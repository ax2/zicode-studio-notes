import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { convertMarkup, readHtml } from "./library/markup";

function preview(content: string) {
  const fragment = document.createElement("template");
  fragment.innerHTML = renderMarkdown(content);
  return fragment.content;
}

function steps(content: string) {
  const page = preview(content);
  return Array.from(page.querySelectorAll("li,p"), element => element.textContent);
}

const schedule = '<ol start="5"><li>东门</li><li>站台</li><li value="10">候车室</li><li>上车</li></ol>' +
  '<ol reversed="reversed"><li>行李</li><li>水杯</li><li>下车</li></ol>';

function importedList(format: string, markup: string) {
  if (format === "html") return readHtml(markup).content;
  const xml = new DOMParser().parseFromString(`<en-note>${markup}</en-note>`, "application/xml");
  return convertMarkup(xml.documentElement).content;
}

it.each(["html", "enml"])("keeps the actual step numbers in %s when rendered and in source", format => {
  const content = importedList(format, schedule);
  expect(steps(content)).toEqual(["5. 东门", "6. 站台", "10. 候车室", "11. 上车", "3. 行李", "2. 水杯", "1. 下车"]);
  expect(content).toContain("10\\. 候车室");
});

it("resets numbering per list and respects zero, negative starts, hidden items and reversed overrides", () => {
  const page = '<ol start="0"><li>甲</li><li>乙</li></ol>' +
    '<ol reversed><li>丙</li><li hidden>跳过</li><li value="-2">丁</li><li>戊</li></ol>' +
    '<ol start="-1" reversed><li>己</li><li>庚</li></ol>';
  expect(steps(readHtml(page).content)).toEqual(["0. 甲", "1. 乙", "3. 丙", "-2. 丁", "-3. 戊", "-1. 己", "-2. 庚"]);
});

it("keeps a nested sequence separate from its outer steps and preserves links and formatting", () => {
  const page = '<ol start="2"><li><strong>上层</strong><ol start="8"><li>内一</li><li>内二</li></ol></li>' +
    '<li><a href="https://example.invalid/map">地图</a></li></ol>';
  const { content } = readHtml(page);
  expect(steps(content)).toEqual(["2. 上层", "8. 内一", "9. 内二", "3. 地图"]);
  expect(preview(content).querySelector("strong")?.textContent).toBe("上层");
  expect(preview(content).querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/map");
});

it("uses ordinary Markdown for default decimal and unordered lists, including invalid counters", () => {
  expect(readHtml('<ol start="oops"><li value="2x">甲</li><li>乙</li></ol><ul><li>丙</li></ul>').content)
    .toBe("1. 甲\n2. 乙\n\n- 丙");
});

it("keeps the same list text across indented exports and discards no spaces between inline labels", () => {
  const a = '<h2>准备</h2>\n<ol start="2">\n  <li><b>带</b> <em>伞</em></li>\n  <li>等车</li>\n</ol>';
  const b = '<h2>准备</h2><ol start="2"><li><b>带</b> <em>伞</em></li><li>等车</li></ol>';
  expect(readHtml(a).content).toBe(readHtml(b).content);
  expect(readHtml(b).content).toContain("**带** *伞*");
});

it("imports leading task states, ignores input data and renders only disabled Markdown checkboxes", () => {
  const page = '<ul><li>  <input type="CHECKBOX" disabled checked value="ignored" onclick="ignored()"> 准备车票</li>' +
    '<li><label><input type="checkbox" name="ignored"/>  <strong>确认天气</strong></label></li>' +
    '<li><p><span><input type="checkbox" checked/></span>带水</p></li></ul>';
  const { content } = readHtml(page);
  expect(content).toBe("- [x] 准备车票\n- [ ] **确认天气**\n- [x] 带水");
  const boxes = preview(content).querySelectorAll<HTMLInputElement>("input");
  expect(Array.from(boxes, box => [box.type, box.checked, box.disabled]))
    .toEqual([["checkbox", true, true], ["checkbox", false, true], ["checkbox", true, true]]);
});

it("does not treat forms, hidden controls, non-leading fields or nested sublists as a parent task", () => {
  const page = '<form><ul><li><input type="checkbox" checked value="ignored">表单</li></ul></form>' +
    '<ul><li><input type="hidden" value="ignored">隐藏字段</li>' +
    '<li><span aria-hidden="true"><input type="checkbox" checked></span>隐藏标记</li>' +
    '<li><input type="checkbox" hidden checked>隐藏选项</li>' +
    '<li>说明 <input type="checkbox" checked>末尾</li>' +
    '<li>清单<ul><li><input type="checkbox" checked>唯一任务</li></ul></li></ul>';
  const { content } = readHtml(page);
  expect(content).not.toContain("ignored");
  expect(content).toContain("- 清单");
  expect(content).toContain("- [x] 唯一任务");
  expect(preview(content).querySelectorAll("input")).toHaveLength(1);
});

it.each(["html", "enml"])("keeps child tasks and numbers independent of unlabeled parents in %s", format => {
  const checked = format === "html" ? '<input type="checkbox" checked>' : '<en-todo checked="true"/>';
  const pending = format === "html" ? '<input type="checkbox">' : '<en-todo/>';
  const lists = '<ol start="4"><li><div><ul><li>' + checked + '北站检票</li><li>' + pending + '南站换乘</li></ul></div></li>' +
    '<li>出站</li><li value="12"><ol reversed="reversed"><li>东桥</li><li>西桥</li></ol></li>' +
    '<li>' + pending + '补票</li></ol>';
  const content = importedList(format, lists);
  expect(content).toBe("- [x] 北站检票\n- [ ] 南站换乘\n5\\. 出站\n2\\. 东桥\n1\\. 西桥\n- [ ] 13\\. 补票");
  expect(steps(content).map(text => text?.trim())).toEqual(["北站检票", "南站换乘", "5. 出站", "2. 东桥", "1. 西桥", "13. 补票"]);
  expect(Array.from(preview(content).querySelectorAll<HTMLInputElement>("input"), box => [box.checked, box.disabled]))
    .toEqual([[true, true], [false, true], [false, true]]);
});

it("does not mark an external form option or hidden field as a completed task", () => {
  const page = '<form id="travel"></form><ul>' +
    '<li><label><input type="checkbox" form="travel" checked value="omit">候选车次</label></li>' +
    '<li><input type="checkbox" form="missing" checked>候选座位</li>' +
    '<li><span aria-hidden="TRUE"><input type="checkbox" checked>omit</span>候选日期</li>' +
    '<li><input type="hidden" value="omit"><input type="checkbox">确认天气</li></ul>';
  const { content } = readHtml(page);
  expect(content).toBe("- 候选车次\n- 候选座位\n- 候选日期\n- [ ] 确认天气");
  expect(preview(content).querySelectorAll("input:checked")).toHaveLength(0);
});

it("does not double a child's marker after empty wrappers or restart the next outer number", () => {
  const page = '<ol><li><div> </div><!-- spacer --><span hidden>omit</span><ul><li>请带车票</li></ul></li>' +
    '<li>复核座位</li></ol><ul><li><ol start="8"><li>进站</li></ol></li></ul>';
  expect(readHtml(page).content).toBe("- 请带车票\n2\\. 复核座位\n\n8\\. 进站");
});

it("keeps a labeled parent's own state and a child's link without promoting the child", () => {
  const page = '<ol start="4"><li><input type="checkbox">准备行程<ul><li><input type="checkbox" checked>' +
    '<a href="https://example.invalid/train">已购车票</a></li></ul></li><li>取票</li></ol>';
  const { content } = readHtml(page);
  expect(steps(content).map(text => text?.trim())).toEqual(["4. 准备行程", "已购车票", "5. 取票"]);
  const view = preview(content);
  expect(Array.from(view.querySelectorAll<HTMLInputElement>("input"), box => box.checked)).toEqual([false, true]);
  expect(view.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/train");
});

it.each([
  "<p><br></p>", "<span> </span><br>", "<style>omit</style>",
  '<label><input type="checkbox" form="outside"></label>', '<input type="checkbox" checked>',
])("does not transfer an empty parent marker to its first child after %s", prefix => {
  const html = `<ol start="4"><li>${prefix}<ul><li><input type="checkbox">北站</li><li>南站</li></ul></li><li>出站</li></ol>`;
  expect(readHtml(html).content).toBe("- [ ] 北站\n- 南站\n5\\. 出站");
});

it("keeps the step number for a numbered task and retains Evernote todo states", () => {
  const page = '<ol start="4"><li><input type="checkbox" checked>签到</li><li>进站</li></ol>' +
    '<ul><li><en-todo checked="true"></en-todo> 出示</li><li><en-todo></en-todo> 归还</li></ul>';
  const { content } = readHtml(page);
  expect(content).toContain("- [x] 4\\. 签到");
  expect(content).toContain("5\\. 进站");
  expect(content).toContain("- [x] 出示\n- [ ] 归还");
});
