import { expect, it } from "vitest";
import { noteHtmlToMarkdown } from "../src/note-html-paste";
import { renderNoteMarkdown } from "../src/note-markdown";
import { convertMarkup, readHtml } from "./library/markup";

const example = "开头\n\n  缩进\n\x60\x60\x60\n- [x] 任务\n## 标题\n[示例](https://example.invalid/test)\n";
const block = "<code>" + example.replaceAll("\n", "<br/>") + "</code>";
const href = "https://example.invalid/station";
const following = '<p>正文 <a href="' + href + '">站台</a></p><h2>终点</h2>';

function parse(source: string, html: string) {
  const result = source === "paste" ? noteHtmlToMarkdown(html) :
    source === "html" ? readHtml(html) :
      convertMarkup(new DOMParser().parseFromString("<en-note>" + html + "</en-note>", "application/xml").documentElement);
  const text = "markdown" in result ? result.markdown : result.content;
  const fragment = document.createElement("template");
  fragment.innerHTML = renderNoteMarkdown(text);
  const page = fragment.content;
  const labels = (selector: string) => Array.from(page.querySelectorAll(selector), el => el.textContent?.trim());
  return { text, page, labels, result };
}

it("retains ordinary pasted links across line breaks and keeps quoted headings inside the quote", () => {
  const html = '<blockquote><h3>原文</h3><p>正文</p></blockquote><a href="' + href + '">东门<br/>西门</a>';
  const { labels, page, result } = parse("paste", html);
  expect(labels("a")).toEqual(["东门", "西门"]);
  expect(page.querySelector("h3")).toBeNull();
  expect(labels("blockquote")).toEqual(["### 原文正文"]);
  expect(result).toMatchObject({ simplified: false });
});

it.each(["html", "enml", "paste"])("uses a single real destination on either side of a code sample in %s", source => {
  const { labels, text, page } = parse(source, '<a href="' + href + '">出发' + block + "到达</a>");
  expect(labels("a")).toEqual(["出发"]);
  expect(text.split(href)).toHaveLength(2);
  expect(page.querySelector("pre code")?.textContent).toBe(example);
  expect(labels("p")).toContain("到达");
});

for (const source of ["html", "enml", "paste"]) {
  it.each(["strong", "em", "h3", "blockquote", "a"])("protects a block inside %s in " + source, tag => {
    const attr = tag === "a" ? ' href="' + href + '"' : "";
    const { page, labels, result } = parse(source, "<" + tag + attr + ">" + block + "</" + tag + ">" + following);
    expect(page.querySelector("pre code")?.textContent).toBe(example);
    expect(page.querySelectorAll("input,h3,strong,em")).toHaveLength(0);
    expect(labels("a,h2")).toEqual(["站台", "终点"]);
    if ("simplified" in result) expect(result.simplified).toBe(true);
    else expect(result.unsupportedLinks).toBe(tag === "a" ? 1 : 0);
  });

  it("keeps neighbouring style and links around multiple examples in " + source, () => {
    const html = "<blockquote><strong>前文" + block + "后文</strong></blockquote>" +
      '<a href="' + href + '">' + block + "实际路线</a>" + following;
    const { page, labels, text } = parse(source, html);
    expect(labels("blockquote strong")).toEqual(["前文", "后文"]);
    expect(Array.from(page.querySelectorAll("pre code"), code => code.textContent)).toEqual([example, example]);
    expect(labels("a")).toEqual(["实际路线", "站台"]);
    expect(text).toContain("[实际路线](" + href + ")");
    expect(labels("h2")).toEqual(["终点"]);
  });

  it("keeps one real heading and does not mistake long inline delimiters for a block in " + source, () => {
    const { page, labels } = parse(source, "<h3>开场" + block + "补充</h3><p><b><code>a\x60\x60b</code></b></p>");
    expect(labels("h3")).toEqual(["开场"]);
    expect(page.querySelector("pre code")?.textContent).toBe(example);
    expect(labels("p")).toContain("补充");
    expect(labels("strong code")).toEqual(["a\x60\x60b"]);
  });
}
