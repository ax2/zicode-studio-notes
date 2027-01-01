import { expect, it } from "vitest";
import { renderNoteMarkdown } from "../src/note-markdown";
import { convertMarkup, readHtml } from "./library/markup";

function preview(content: string) {
  const fragment = document.createElement("template");
  fragment.innerHTML = renderNoteMarkdown(content);
  return fragment.content;
}

const example = "首行\n\n  缩进\n\x60\x60\x60\n- [x] 示例任务\n## 示例标题\n";
const code = '<pre><code><span aria-hidden="true">01</span>' + example.replaceAll("\n", "<br/>") + "</code></pre>";

it.each(["html", "enml"])("separates a leading code fence from visible step numbers in %s", format => {
  const html = '<ol start="4"><li>' + code + '<p>检查</p></li><li>下一步</li></ol><h2>到站</h2>';
  const { content } = format === "html" ? readHtml(html) :
    convertMarkup(new DOMParser().parseFromString("<en-note>" + html + "</en-note>", "application/xml").documentElement);
  expect(content).toContain("4\\.\n\n\x60\x60\x60\x60\n" + example + "\n\x60\x60\x60\x60\n\n检查\n5\\. 下一步");
  const page = preview(content);
  expect(page.querySelector("pre code")?.textContent).toBe(example);
  expect(page.querySelectorAll("input")).toHaveLength(0);
  expect(Array.from(page.querySelectorAll("h2"), h => h.textContent)).toEqual(["到站"]);
});

it.each(['<input type="checkbox" checked>', '<en-todo checked="true"></en-todo>'])(
  "keeps real tasks outside their code examples with %s", check => {
    const html = '<ol reversed start="0"><li>' + check + code + '</li><li>检查</li></ol>' +
      '<ul><li>' + check + '<code>上<br/>下</code></li><li>收尾</li></ul>';
    const { content } = readHtml(html);
    expect(content).toContain("- [x] 0\\.\n\n");
    expect(content).toContain("-1\\. 检查");
    const page = preview(content);
    expect(Array.from(page.querySelectorAll("pre code"), c => c.textContent)).toEqual([example, "上\n下"]);
    expect(page.querySelectorAll("input:checked")).toHaveLength(2);
    expect(page.querySelectorAll("li")[1].textContent).toMatch(/代码块|Code block/);
    expect(page.querySelectorAll("li")[2].textContent).toBe("收尾");
  },
);

it("keeps an unnumbered code sample intact in a quote, without a stray bullet or task", () => {
  const { content } = readHtml("<blockquote><ul><li>" + code + "</li></ul><p>引文</p></blockquote>");
  const page = preview(content);
  expect(page.querySelector("pre code")?.textContent).toBe(example);
  expect(page.querySelector("blockquote")?.textContent).toBe("引文");
  expect(page.querySelectorAll("li,input")).toHaveLength(0);
});

it("leaves an inline span with long delimiters and a labelled task on the same line", () => {
  const { content } = readHtml('<ul><li><code>a\x60\x60b</code> 仍是行内</li>' +
    '<li><input type="checkbox">复核' + code + "</li></ul>");
  expect(content).toContain("- \x60\x60\x60a\x60\x60b\x60\x60\x60 仍是行内\n- [ ] 复核\n\n");
  expect(preview(content).querySelector("li code")?.textContent).toBe("a\x60\x60b");
});
