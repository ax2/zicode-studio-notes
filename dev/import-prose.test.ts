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

it.each(["html", "enml"])("keeps word boundaries outside emphasis and links in %s", kind => {
  const body = '<p>Room<strong> 12 </strong>seats<em> 20</em> people.</p>' +
    '<p>Follow<a href="https://example.invalid/map"> the map </a>to the hall.</p>' +
    "<p><b>Plan </b><i>B</i> at<b> 9 </b>am.</p><p>从<strong>东门</strong>进。</p>";
  const { content } = kind === "html" ? readHtml(body) :
    convertMarkup(new DOMParser().parseFromString("<en-note>" + body + "</en-note>", "application/xml").documentElement);
  expect(content).toBe("Room **12** seats *20* people.\n\nFollow [the map](https://example.invalid/map) " +
    "to the hall.\n\n**Plan** *B* at **9** am.\n\n从**东门**进。");
  const page = preview(content);
  expect(paragraphs(page)).toEqual(["Room 12 seats 20 people.", "Follow the map to the hall.",
    "Plan B at 9 am.", "从东门进。"]);
  expect(page.querySelector("a")?.textContent).toBe("the map");
});

it.each(["html", "enml"])("separates literal backticks from the code delimiters in %s", kind => {
  const body = "<p>字段 <code>\x60field\x60</code>。</p><p>左 <code>\x60start</code> 右 <code>end\x60</code>。</p>" +
    "<p>两枚 <code>\x60\x60two\x60\x60</code> 一枚 <code>\x60</code>。</p>" +
    "<p><del><code> padded </code></del> <code>first\x60\x60second</code> <code>x  y</code></p>";
  const { content } = kind === "html" ? readHtml(body) :
    convertMarkup(new DOMParser().parseFromString("<en-note>" + body + "</en-note>", "application/xml").documentElement);
  const pair = "\x60\x60", three = pair + "\x60";
  expect(content).toBe([
    "字段 " + pair + " \x60field\x60 " + pair + "。",
    "左 " + pair + " \x60start " + pair + " 右 " + pair + " end\x60 " + pair + "。",
    "两枚 " + three + " \x60\x60two\x60\x60 " + three + " 一枚 " + pair + " \x60 " + pair + "。",
    "~~" + pair + "  padded  " + pair + "~~ " + three + "first\x60\x60second" + three + " \x60x  y\x60",
  ].join("\n\n"));
});

it("collapses spaces shared by inline siblings without changing code or line breaks", () => {
  const { content } = readHtml("<blockquote>Meet <strong> at <em> 2 </em></strong>by noon.</blockquote>" +
    "<p>From<span> </span><b>\n east\t</b> <i> to </i><span> west.</span></p>" +
    "<p>One<br><b> two </b>three</p><p>Keep<em> </em><code>x  y</code>.</p>");
  expect(content).toBe("> Meet **at *2*** by noon.\n\nFrom **east** *to* west.\n\nOne\n **two** three\n\nKeep \x60x  y\x60\\.");
  const page = preview(content);
  expect(page.querySelector("blockquote")?.textContent).toBe("Meet at 2 by noon.");
  expect(paragraphs(page)).toEqual(["From east to west.", "One", " two three", "Keep x  y."]);
});

it("keeps spaced corrections, table cells, list labels and literal replacement characters", () => {
  const { content } = readHtml("<ul><li>Buy<b> $&amp; </b>today</li></ul>" +
    "<table><tr><td>Row<em> 3 </em>only</td></tr></table><p>Use<del> red </del><b> blue </b>ink</p>");
  const page = preview(content);
  expect(page.querySelector("li")?.textContent).toBe("Buy $& today");
  expect(page.querySelector("td")?.textContent).toBe("Row 3 only");
  expect(paragraphs(page)).toEqual(["Use red blue ink"]);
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

const letter = [
  "<p>来信</p><blockquote cite='https://source.invalid/'>",
  "<p>从<strong>东门</strong>进。</p><p>凭电子票<br/>请提前登记。</p>",
  '<div hidden="hidden">隐藏</div><p><a href="https://example.invalid/tickets">购票</a></p>',
  "</blockquote><p>我会提前到。</p><blockquote>雨天在室内等候。</blockquote><p>&gt;12 人</p>",
].join("");

it.each(["html", "enml"])("keeps quoted paragraphs separate from the author's words in %s", kind => {
  const { content } = kind === "html" ? readHtml(letter) :
    convertMarkup(new DOMParser().parseFromString("<en-note>" + letter + "</en-note>", "application/xml").documentElement);
  expect(content).toBe("来信\n\n> 从**东门**进。\n>\n> 凭电子票\n> 请提前登记。\n>\n" +
    "> [购票](https://example.invalid/tickets)\n\n我会提前到。\n\n> 雨天在室内等候。\n\n\\>12 人");
  const page = preview(content);
  const quotes = page.querySelectorAll("blockquote");
  expect(quotes).toHaveLength(2);
  expect(quotes[0].querySelectorAll("br")).toHaveLength(5);
  expect(quotes[0].querySelector("strong")?.textContent).toBe("东门");
  expect(quotes[0].querySelector("a")?.href).toBe("https://example.invalid/tickets");
  expect(quotes[1].textContent).toBe("雨天在室内等候。");
  expect(paragraphs(page)).toEqual(["来信", "我会提前到。", ">12 人"]);
});

it("keeps nested and adjacent quotes, and ignores empty or hidden ones", () => {
  const { content } = readHtml("<blockquote>原话<blockquote>更早的来信</blockquote>补充</blockquote>" +
    "<blockquote>另一人</blockquote><blockquote hidden>不显示</blockquote><blockquote><br></blockquote>");
  expect(content).toBe("> 原话\n>\n> > 更早的来信\n>\n> 补充\n\n> 另一人");
  expect(preview(content).querySelectorAll("blockquote")).toHaveLength(2);
});

it("keeps standalone code, lists and tables usable between quoted paragraphs", () => {
  const code = "  sample()\n\n\x60\x60\x60\n&gt; quoted\n\n| x |\n";
  const { content } = readHtml("<blockquote><p>示例</p><pre>" + code + "</pre>" +
    "<p>准备</p><ul><li>车票</li></ul><table><tr><td>东</td><td>西</td></tr></table>" +
    "<p>结束</p></blockquote><p>记录</p>");
  const page = preview(content);
  expect(Array.from(page.querySelectorAll("blockquote"), item => item.textContent)).toEqual(["示例", "准备", "结束"]);
  expect(page.querySelector("pre code")?.textContent).toBe(code.replace("&gt;", ">"));
  expect(page.querySelector("li")?.textContent).toBe("车票");
  expect(Array.from(page.querySelectorAll("td"), cell => cell.textContent)).toEqual(["东", "西"]);
  expect(paragraphs(page)).toEqual(["记录"]);
});
