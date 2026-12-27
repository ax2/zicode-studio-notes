import { expect, it } from "vitest";
import { noteHtmlToMarkdown } from "./note-html-paste";
import { renderNoteMarkdown } from "./note-markdown";

function paste(html: string) {
  const { markdown, simplified } = noteHtmlToMarkdown(html);
  const template = document.createElement("template");
  template.innerHTML = renderNoteMarkdown(markdown);
  const page = template.content;
  const texts = (selector: string) => Array.from(page.querySelectorAll(selector), node => node.textContent);
  return { markdown, simplified, page, texts };
}

it.each([
  ["strong", "**"], ["b", "**"], ["em", "*"], ["i", "*"],
  ["del", "~~"], ["s", "~~"], ["strike", "~~"],
])("preserves spaces outside %s, including shared whitespace", (tag, marker) => {
  const { markdown, texts } = paste("<p>Gate<" + tag + "> 12 </" + tag + ">opens.</p>" +
    "<p>Gate <" + tag + ">\n12  </" + tag + "> opens.</p><p>从<" + tag + ">东门</" + tag + ">进。</p>");
  expect(markdown.split("\n\n")).toEqual(["Gate " + marker + "12" + marker + " opens.",
    "Gate " + marker + "12" + marker + " opens.", "从" + marker + "东门" + marker + "进。"]);
  expect(texts("p")).toEqual(["Gate 12 opens.", "Gate 12 opens.", "从东门进。"]);
});

it("keeps the spacing of an inline selection inserted between existing words", () => {
  expect(paste("<strong> 12 </strong>").markdown).toBe(" **12** ");
  expect(paste('<a href="https://example.invalid/"> map </a>').markdown).toBe(" [map](https://example.invalid/) ");
  expect(paste("<del> old </del><em> new </em>").markdown).toBe(" ~~old~~ *new* ");
  expect(paste("<strong> \n </strong>").markdown).toBe("");
  expect(paste("\n<p> 12 </p>\n").markdown).toBe("12");
});

it.each(["strong", "span style='color: red'", "em", "del"])("keeps code fences inside %s inert", tag => {
  const body = "+ 5\n\n[Example](https://example.invalid/)";
  const { page, texts, simplified } = paste("<" + tag + "><pre>" + body + "</pre></" + tag.split(" ")[0] + ">");
  expect(texts("pre code")).toEqual([body]);
  expect(page.querySelector("a,li")).toBeNull();
  expect(simplified).toBe(true);
});

it("keeps spaces outside nested colors and leaves unrelated punctuation alone", () => {
  const { markdown } = paste('<p>Open<strong style="color: red"> now </strong>only.</p>' +
    "<p>Use --version or -2.25. Read 2026. Notes.</p>");
  expect(markdown).toBe('Open **<span style="color:#ff0000">now</span>** only.\n\nUse --version or -2.25. Read 2026. Notes.');
});

it("keeps a readable link label apart from its surrounding words", () => {
  const { markdown, page, texts } = paste('<p>Use<a href="https://example.invalid/map"> the map </a>now.</p>');
  expect(markdown).toBe("Use [the map](https://example.invalid/map) now.");
  expect(texts("p")).toEqual(["Use the map now."]);
  expect(texts("a")).toEqual(["the map"]);
  expect(page.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/map");
});

it("preserves nested, adjacent and whitespace-only wrappers without inventing spaces", () => {
  const { texts } = paste("<p>Meet<strong> at <em> noon </em></strong>today.</p>" +
    "<p>Room <span> </span><i>  A </i><b> opens </b>now.</p>" +
    "<p>First<del> </del>second<em> $&amp; </em>third.</p>");
  expect(texts("p")).toEqual(["Meet at noon today.", "Room A opens now.", "First second $& third."]);
});

it("wraps each line with its own emphasis and keeps explicit line breaks", () => {
  const { markdown, texts } = paste("<p>Gate<strong> 1<br/>2 </strong>opens.</p>");
  expect(markdown).toBe("Gate **1**\n**2** opens.");
  expect(texts("strong")).toEqual(["1", "2"]);
});

it.each([
  ["2026. 春季", "2026. 春季"], ["<span>20</span>26. 春季", "2026. 春季"],
  ["<span>2026</span><span>.</span> 春季", "2026. 春季"],
  ["+ 12 分钟", "+ 12 分钟"], ["<span>-</span> 4 度", "- 4 度"],
  ["---", "---"], ["<span>--</span>-", "---"], ["- [x] sample", "- [x] sample"],
  ["&gt; 10", "> 10"], ["# 原样", "# 原样"], ["-2.5 或 +15", "-2.5 或 +15"],
])("preserves literal paragraph markers in %s", (html, expected) => {
  const { texts, page, simplified } = paste("<p>" + html + "</p><div>Line<br>" + html + "</div>");
  expect(texts("p")).toEqual([expected, "Line", expected]);
  expect(page.querySelector("ol,ul,hr,input,blockquote,h1")).toBeNull();
  expect(simplified).toBe(false);
});

it("keeps real list markers, checkboxes, headings, quotes and dividers structural", () => {
  const { page, texts } = paste("<h2>Times</h2><ol><li>Room<b> 3 </b>only</li></ol>" +
    "<ul><li><input type='checkbox' checked>Buy<em> 2 </em>tickets</li></ul>" +
    "<blockquote>Meet<a href='https://example.invalid/'> at </a>noon</blockquote><hr/>");
  expect(texts("h2")).toEqual(["Times"]);
  expect(texts("ol li")).toEqual(["Room 3 only"]);
  expect(texts("ul li")[0]?.trim()).toBe("Buy 2 tickets");
  expect(page.querySelector("input:checked")).not.toBeNull();
  expect(texts("blockquote")).toEqual(["Meet at noon"]);
  expect(page.querySelectorAll("hr")).toHaveLength(1);
});

it("preserves code, cell boundaries and source punctuation", () => {
  const { texts, page } = paste("<pre>2026. log\n- run\n---\n+ 12</pre>" +
    "<table><tr><th>Gate</th><th>Note</th></tr><tr><td>Open<i> at </i>8</td>" +
    "<td>+ 2 | - 3<br/>2026. Spring</td></tr></table><p>See <code>  x  y  </code> now.</p>");
  expect(texts("code")).toEqual(["2026. log\n- run\n---\n+ 12", "  x  y  "]);
  expect(texts("td")).toEqual(["Open at 8", "+ 2 | - 32026. Spring"]);
  expect(page.querySelectorAll("td br")).toHaveLength(1);
});
