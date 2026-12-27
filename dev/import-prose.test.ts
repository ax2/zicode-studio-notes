import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { convertMarkup, readHtml } from "./library/markup";

function preview(content: string) {
  const template = document.createElement("template");
  template.innerHTML = renderMarkdown(content);
  return template.content;
}

function paragraphs(page: DocumentFragment) {
  return Array.from(page.querySelectorAll("p"), p => p.textContent);
}

const plan = [
  "<h2>集合计划</h2>",
  "<p><del>北门 08:00</del> 改为 <strong>南门 09:30</strong></p>",
  "<p>2026. 春季观察</p><p>&gt; 12 人请分组</p><p># 路线标签</p>",
  "<div>+ 补给站</div><div>- 临时入口</div><p>---</p>",
  "<p>示例 ~~备用~~ 与 &amp;lt;入口&amp;gt;</p>",
  "<ol><li>签到</li><li>出发</li></ol>",
].join("");

it.each(["html", "enml"])("distinguishes literal prose from deleted words and real structure in %s", kind => {
  const { content } = kind === "html" ? readHtml(plan) :
    convertMarkup(new DOMParser().parseFromString("<en-note>" + plan + "</en-note>", "application/xml").documentElement);
  const page = preview(content);
  expect(paragraphs(page)).toEqual(["北门 08:00 改为 南门 09:30", "2026. 春季观察", "> 12 人请分组",
    "# 路线标签", "+ 补给站", "- 临时入口", "---", "示例 ~~备用~~ 与 &lt;入口&gt;"]);
  expect(content).toContain("~~北门 08:00~~ 改为 **南门 09:30**");
  expect(content).toContain("2026\\. 春季观察");
  expect(page.querySelector("h1,hr,ul,blockquote")).toBeNull();
  expect(page.querySelector("h2")?.textContent).toBe("集合计划");
  expect(page.querySelectorAll("del")).toHaveLength(1);
  expect(page.querySelector("del")?.textContent).toBe("北门 08:00");
  expect(page.querySelector("strong")?.textContent).toBe("南门 09:30");
  expect(Array.from(page.querySelectorAll("ol li"), item => item.textContent)).toEqual(["签到", "出发"]);
});

it("handles line breaks, split text, literal tilde fences and preserved source backslashes", () => {
  const text = "<p>  <span>2026</span>. 春天<br/> &gt;15<br/>##<span> 仅作说明</span></p>" +
    "<div>~~~</div><div>正文</div><div>~~~</div><p>\\&gt; 原样 &amp;amp; \\~~后文~~</p>";
  const page = preview(readHtml(text).content);
  expect(paragraphs(page)).toEqual(["2026. 春天", " >15", "## 仅作说明", "~~~", "正文", "~~~", "\\> 原样 &amp; \\~~后文~~"]);
  expect(page.querySelector("del,pre,ol,blockquote,h2")).toBeNull();
});

it("keeps real strikethrough across nested elements, line breaks, lists and links", () => {
  const body = '<p>甲<s> 旧 </s>乙<strike>丙<br>丁</strike></p>' +
    '<del><ul><li><s>甲</s></li><li><a href="https://example.invalid/t">乙</a></li></ul></del>' +
    '<table><tr><td><del>旧 | 时间</del></td></tr></table>';
  const page = preview(readHtml(body).content);
  expect(paragraphs(page)).toEqual(["甲 旧 乙丙", "丁"]);
  expect(Array.from(page.querySelectorAll("del"), node => node.textContent))
    .toEqual(["旧", "丙", "丁", "甲", "乙", "旧 | 时间"]);
  expect(page.querySelectorAll("ul li")).toHaveLength(2);
  expect(page.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/t");
  expect(page.querySelector("td")?.textContent).toBe("旧 | 时间");
});

it("leaves preformatted text and inline code alone and does not turn plain text into a table", () => {
  const text = "# 指令\n2026. 春天\n> 12\n~~文字~~";
  const body = "<pre><code>" + text + "</code></pre><p><code>~~示例~~</code></p>" +
    "<div>甲|乙</div><div>---|---</div><div>普通文字</div>";
  const page = preview(readHtml(body).content);
  expect(page.querySelector("pre code")?.textContent).toBe(text);
  expect(page.querySelector("p code")?.textContent).toBe("~~示例~~");
  expect(page.querySelector("table,del")).toBeNull();
  expect(paragraphs(page)).toEqual(["~~示例~~", "甲|乙", "---|---", "普通文字"]);
});

it("keeps inline code within a correction and leaves quoted code samples untouched", () => {
  const { content } = readHtml("<p><del><code>old()</code></del> <code>new()</code></p>" +
    "<pre><del>~~literal~~</del></pre>");
  const page = preview(content);
  expect(page.querySelector("del code")?.textContent).toBe("old()");
  expect(page.querySelectorAll("del")).toHaveLength(1);
  expect(page.querySelector("pre code")?.textContent).toBe("~~literal~~");
});

it("preserves ordinary punctuation in Markdown and avoids treating a link after an exclamation as an image", () => {
  const prose = "C# 12 + 3.14 - 2.75 & 更多";
  const { content } = readHtml('<p>' + prose + '</p><p>Go!<a href="https://example.invalid/map">地图</a></p>');
  const page = preview(content);
  expect(content).toContain(prose);
  expect(page.querySelector("img")).toBeNull();
  expect(page.querySelector("a")?.textContent).toBe("地图");
  expect(paragraphs(page)).toEqual([prose, "Go!地图"]);
});
