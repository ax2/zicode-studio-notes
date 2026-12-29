import { describe, expect, it } from "vitest";
import { noteHtmlToMarkdown } from "./note-html-paste";
import { renderNoteMarkdown } from "./note-markdown";

function paste(html: string) {
  const { markdown, simplified } = noteHtmlToMarkdown(html);
  const view = document.createElement("template");
  view.innerHTML = renderNoteMarkdown(markdown);
  const code = Array.from(view.content.querySelectorAll("code"), node => node.textContent);
  return { markdown, simplified, code, content: view.content };
}

describe("pasting HTML code", () => {
  it.each([
    ["plain", "plain"], ["echo \x60date\x60 today", "echo \x60date\x60 today"],
    ["\x60\x60plan\x60\x60", "\x60\x60plan\x60\x60"], ["\x60start", "\x60start"], ["end\x60", "end\x60"],
    [" a \x60b\x60 ", " a \x60b\x60 "], ["  one  ", "  one  "], ["   ", "   "],
    ["&lt;item&gt;&amp;cost", "<item>&cost"], ["C:\\arc\\", "C:\\arc\\"],
  ])("keeps the original inline code in case %#", (input, expected) => {
    const result = paste("<p>执行 <code>" + input + "</code>，结束。</p>");
    expect(result.simplified).toBe(false);
    expect(result.code).toEqual([expected]);
    expect(result.content.textContent).toContain("执行 " + expected + "，结束。");
  });

  it("keeps actual links outside a code example and does not activate the example", () => {
    const example = "\x60a\x60 [路线](https://example.invalid/demo) ![图](map.png) [[手册]]";
    const result = paste("<p>查看 <code>" + example + "</code> 后去<a href='https://example.invalid/real'>地图</a></p>");
    expect(result.code).toEqual([example]);
    expect(result.content.querySelectorAll("a")).toHaveLength(1);
    expect(result.content.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/real");
    expect(result.content.querySelector("img")).toBeNull();
    expect(result.simplified).toBe(false);
  });

  it("preserves line breaks, blank lines, nested syntax tokens and the last LF", () => {
    const result = paste("<pre><code><span>one</span><br><br><span>  two</span><br>\tthree\n\n</code></pre>");
    const expected = "one\n\n  two\n\tthree\n\n";
    expect(result.markdown).toBe("\x60\x60\x60\n" + expected + "\n\x60\x60\x60");
    expect(result.code).toEqual([expected]);
    expect(result.simplified).toBe(false);
  });

  it("uses a longer block fence around Markdown samples and nested markup", () => {
    const result = paste("<pre><b>## Example</b><br>\x60\x60\x60\x60<br><i>[label](map.md)</i><br>\x60\x60\x60\x60</pre>");
    expect(result.markdown.startsWith("\x60".repeat(5) + "\n")).toBe(true);
    expect(result.code).toEqual(["## Example\n\x60\x60\x60\x60\n[label](map.md)\n\x60\x60\x60\x60"]);
    expect(result.content.querySelector("a, b, i, h2")).toBeNull();
  });

  it.each(["pre", "code", "p"])("filters hidden and omitted subtrees in %s", tag => {
    const excluded = [
      "<span hidden>omit1</span>", "<span aria-hidden='true'>omit2</span>",
      "<span style='display: none'>omit3</span>", "<span style='visibility:hidden'>omit4</span>",
      "<svg><text>omit5</text></svg>", "<math><mi>omit6</mi></math>",
      "<script type='text/plain'>omit7</script>", "<style>omit8</style>",
      "<button>omit9</button>", "<select><option>omit10</option></select>",
      "<textarea>omit11</textarea>", "<iframe>omit12</iframe>", "<template>omit13</template>",
    ];
    for (const node of excluded) {
      const result = paste("<" + tag + ">a<span>" + node + "</span>b</" + tag + ">");
      expect(result.markdown, node).not.toContain("omit");
      expect(result.simplified, node).toBe(true);
      if (tag !== "p") expect(result.code, node).toEqual(["ab"]);
    }
  });

  it("does not treat escaped code that reads like HTML as an element", () => {
    const result = paste("<pre>&lt;script&gt;sample&lt;/script&gt; &amp; &lt;br&gt;</pre>");
    expect(result.code).toEqual(["<script>sample</script> & <br>"]);
    expect(result.content.querySelector("script,br")).toBeNull();
    expect(result.simplified).toBe(false);
  });

  it("respects the same depth limit inside a code span as in ordinary text", () => {
    const result = paste("<code>left" + "<span>".repeat(85) + "omitted" + "</span>".repeat(85) + "right</code>");
    expect(result.code).toEqual(["leftright"]);
    expect(result.simplified).toBe(true);
  });

  it("keeps multiline code literal even when the source has no pre wrapper", () => {
    const result = paste("<code>step 1<br>step 2<br>[literal](map.md)</code>");
    expect(result.code).toEqual(["step 1\nstep 2\n[literal](map.md)"]);
    expect(result.content.querySelector("a")).toBeNull();
  });

  it("joins block boundaries once and keeps explicit empty lines inside the fence", () => {
    const html = "<p>before</p>\n  <pre>A<br><br><br><br>B</pre><p>after</p>";
    const result = paste(html);
    expect(result.markdown).toBe("before\n\n\x60\x60\x60\nA\n\n\n\nB\n\x60\x60\x60\n\nafter");
    expect(result.code).toEqual(["A\n\n\n\nB"]);
  });

  it("keeps visible code lines pasted as highlighted block elements", () => {
    const result = paste("<pre><div>line 1</div><div hidden>omit</div>" +
      "<div><span>  line</span> 2</div><div><br></div><div>line 4</div></pre>");
    expect(result.code).toEqual(["line 1\n  line 2\n\nline 4"]);
    expect(result.simplified).toBe(true);
  });

  it("uses source line breaks between highlighted rows without adding blank lines", () => {
    const result = paste("<pre><div>first</div>\n<div>  second</div>\n\n<div>fourth</div></pre>");
    expect(result.code).toEqual(["first\n  second\n\nfourth"]);
  });

  it("joins adjacent code across omitted markup without activating example links", () => {
    const result = paste("<p><code>north</code><!--split--><code>_gate</code>" +
      "<span hidden>omit</span><code>[demo](https://example.invalid)</code> and <code>east</code></p>");
    expect(result.code).toEqual(["north_gate[demo](https://example.invalid)", "east"]);
    expect(result.content.querySelector("a")).toBeNull();
    expect(result.simplified).toBe(true);
  });

  it("keeps consecutive code runs together without manufacturing ticks", () => {
    const result = paste("<p><code>echo </code><code>\x60date\x60</code><code> now</code> then <code>x</code></p>");
    expect(result.code).toEqual(["echo \x60date\x60 now", "x"]);
    expect(result.simplified).toBe(false);
  });

  it("keeps a literal pipe in one table cell and does not expand an extra column", () => {
    const result = paste("<table><tr><th>Command</th><th>Result</th></tr>" +
      "<tr><td><code>\x60a\x60 | b [示例](map.md)</code></td><td>ok</td></tr></table>");
    expect(result.simplified).toBe(true);
    expect(Array.from(result.content.querySelectorAll("td"), cell => cell.textContent))
      .toEqual(["\x60a\x60 | b [示例](map.md)", "ok"]);
    expect(result.content.querySelector("a")).toBeNull();
  });

  it("keeps nested code literal in a list without collapsing block lines", () => {
    const result = paste("<ol><li>Step <code>a\x60b</code></li><li><pre>line 1<br><br>  line 2</pre></li></ol>");
    expect(result.code).toEqual(["a\x60b", "line 1\n\n  line 2"]);
  });

  it("filters hidden list items, rows, groups and cells before retaining a code block", () => {
    const result = paste("<ol><li hidden><code>omit</code></li><li>keep</li></ol>" +
      "<table><thead><tr><th>Label</th><th>Value</th></tr></thead><tbody hidden><tr><td>omit</td></tr></tbody>" +
      "<tbody><tr style='display:none'><td>omit</td></tr><tr><td hidden><code>omit</code></td><td>right</td></tr></tbody></table>");
    expect(result.markdown).not.toContain("omit");
    expect(result.content.querySelector("li")?.textContent).toBe("keep");
    expect(Array.from(result.content.querySelectorAll("td"), cell => cell.textContent)).toEqual(["", "right"]);
    expect(result.simplified).toBe(true);
  });

  it("ignores image and link behavior in code while retaining visible labels", () => {
    const result = paste("<pre><img src='https://example.invalid/skip'>show " +
      "<a href='https://example.invalid/skip'>value</a><input value='omit'></pre>");
    expect(result.code).toEqual(["show value"]);
    expect(result.simplified).toBe(true);
    expect(result.markdown).not.toMatch(/example.invalid|omit/);
  });

  it("does not copy document metadata into the body", () => {
    const result = paste("<html><head><title>omit</title></head><body><pre><canvas>omit</canvas>ok</pre></body></html>");
    expect(result.markdown).not.toContain("omit");
    expect(result.code).toEqual(["ok"]);
    expect(result.simplified).toBe(true);
  });

  it("does not create empty markers for omitted-only inline content", () => {
    expect(noteHtmlToMarkdown("A<code><style>omit</style></code>B")).toEqual({ markdown: "AB", simplified: true });
    expect(noteHtmlToMarkdown("A<code></code>B")).toEqual({ markdown: "AB", simplified: false });
  });
});
