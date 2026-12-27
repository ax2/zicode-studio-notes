import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { convertMarkup, readHtml } from "./library/markup";

function convert(kind: string, html: string) {
  if (kind === "html") return readHtml(html);
  const xml = new DOMParser().parseFromString("<en-note>" + html + "</en-note>", "application/xml");
  expect(xml.querySelector("parsererror")).toBeNull();
  return convertMarkup(xml.documentElement);
}

function preview(content: string) {
  const template = document.createElement("template");
  template.innerHTML = renderMarkdown(content);
  return template.content;
}

for (const kind of ["html", "enml"]) {
  it.each([
    ["<div><span>if outside &lt; 5:</span></div><div>    warm_up()</div><div><br/></div><div>\tlog()</div>",
      "if outside < 5:\n    warm_up()\n\n\tlog()"],
    ["lead<div><span>one</span><b>!</b></div><p>two</p>end", "lead\none!\ntwo\nend"],
    ["<div>one<br/></div><div>two</div>\n<div>three</div>\n\n", "one\ntwo\nthree\n\n"],
    ["one\n\n\n<span>  two</span><br/><br/>", "one\n\n\n  two\n\n"],
    ["<div>one</div><div hidden='hidden'>skip</div><div><code>two</code></div>", "one\ntwo"],
    ["<div>one</div><div><div>two</div><div>three</div></div><div>four</div>", "one\ntwo\nthree\nfour"],
  ])("keeps highlighted lines in " + kind + " for %s", (markup, expected) => {
    const { content } = convert(kind, "<p>start</p><pre><code>" + markup + "</code></pre><p>end</p>");
    expect(content).toBe("start\n\n\x60\x60\x60\n" + expected + "\n\x60\x60\x60\n\nend");
    expect(preview(content).querySelector("pre code")?.textContent).toBe(expected);
  });

  it("uses one delimiter per adjacent token run in " + kind, () => {
    const { content } = convert(kind, "<p>Use <code>north</code><code>_gate</code> " +
      "<code>west</code><!-- note --><code>_gate</code> or <code>south</code> <code>gate</code>。</p>");
    expect(content).toBe("Use \x60north_gate\x60 \x60west_gate\x60 or \x60south\x60 \x60gate\x60。");
    expect(preview(content).querySelectorAll("code")).toHaveLength(4);
  });

  it("protects literal ticks split across tokens and keeps corrections in " + kind, () => {
    const { content } = convert(kind, "<del><code>\x60</code><code>run</code><code>\x60</code></del>" +
      "<p><code> start</code><code> here </code></p>");
    expect(content).toBe("~~\x60\x60 \x60run\x60 \x60\x60~~\n\n\x60\x60  start here  \x60\x60");
  });

  it("renders multiline code as a block and never activates an example link in " + kind, () => {
    const { content } = convert(kind, "<code>plan<br/>[route](https://example.invalid)</code>");
    const page = preview(content);
    expect(page.querySelector("a")).toBeNull();
    expect(page.querySelector("pre code")?.textContent).toBe("plan\n[route](https://example.invalid)");
  });

  it("omits hidden numbers while keeping overridden and unrelated styles in " + kind, () => {
    const { content } = convert(kind, "<pre><code>" +
      '<span style="display: none !important">skip</span><span style="color: red">a</span>' +
      '<span style="visibility: hidden;">skip</span><span style="display:none;display:inline">b</span>' +
      '<span style="visibility:collapse">skip</span><span style="--display:none">c</span>' +
      '<span aria-hidden="true">skip</span><span hidden="hidden">skip</span>' +
      '<span style="DISPLAY: NONE"><em>skip</em></span></code></pre>');
    expect(content).toBe("\x60\x60\x60\nabc\n\x60\x60\x60");
  });

  it("applies the same filter to skipped media, encrypted sections and list counters in " + kind, () => {
    const { content, media, encrypted } = convert(kind, '<ol reversed="reversed">' +
      '<li style="display:none"><img alt="skip"/><en-crypt>skip</en-crypt></li><li>begin</li><li>end</li></ol>' +
      "<pre><img alt='label'/><en-crypt>skip</en-crypt></pre>");
    expect(content).toMatch(/^2\\\. begin\n1\\\. end/);
    expect(content).not.toContain("skip");
    expect([media, encrypted]).toEqual([1, 1]);
  });

  it("preserves table columns around multiline and split code in " + kind, () => {
    const { content } = convert(kind, "<table><tr><td><code>north</code><code>_gate</code></td>" +
      "<td><pre><div>a | b</div><div>next</div></pre></td></tr></table>");
    const page = preview(content);
    expect(Array.from(page.querySelectorAll("td"), cell => cell.textContent)).toEqual(["north_gate", "a | bnext"]);
    expect(page.querySelectorAll("td br")).toHaveLength(1);
  });
}

it("still bounds depth while reading grouped code tokens", () => {
  expect(() => readHtml("<code>x</code><code>" + "<span>".repeat(65) + "y" + "</span>".repeat(65) + "</code>")).toThrow();
});
