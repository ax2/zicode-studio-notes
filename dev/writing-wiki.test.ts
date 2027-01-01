import { expect, it, vi } from "vitest";
import { wikilinkMarkdown } from "../src/note-links";
import { mount } from "../src/visualEngine";
import type { VisualEditor } from "../src/visualTypes";
import { wikiTitleUrl } from "../src/wiki-markdown";

async function reformat(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const changed = vi.fn(), failed = vi.fn();
  const editor: VisualEditor = await mount(root, markdown, {
    label: "Visual", unavailable: "Image unavailable", paste: () => "", changed, failed,
  });
  try {
    expect(changed).not.toHaveBeenCalled();
    const tokens = [...root.querySelectorAll(".notes-visual-token")].map(node => node.textContent);
    expect(root.querySelector("img[src],img:not(.ProseMirror-separator),script")).toBeNull();
    editor.format("heading");
    expect(failed).not.toHaveBeenCalled();
    const source: string = changed.mock.lastCall?.[0];
    // Multiline headings use a Setext underline.
    expect(source).toMatch(/^## |\n-+\n$/);
    return { source, tokens, reading: wikilinkMarkdown(source) };
  } finally {
    await editor.destroy();
    root.remove();
  }
}

it.each([
  ["See ", "行程*更新*说明", "集合时间"],
  ["Return ", "路线~~回程~~", "**返程**"],
  ["A &amp; B ", "车票(周末)", "取_票_点"],
  ["Escaped \\*text\\* ", "杭州", "检票"],
  ["Literal ", "A&amp;B", "X &copy; Y"],
  ["Alias ", "Map", "*East* | **West**"],
  ["Literal ", "A[B", "C"],
  ["Code ", "Plan_A_B", "`Gate`"],
  ["Markup ", "Map", "<img src=x>"],
])("preserves the literal target and label on editing %s%s", async (prefix, title, alias) => {
  const link = "[[" + title + "|" + alias + "]]";
  const { source, tokens, reading } = await reformat(prefix + link + " after");
  expect(tokens).toEqual([link]);
  expect(source).toContain(link);
  expect(reading).toContain("](" + wikiTitleUrl(title) + ")");
});

it("preserves adjacent targets and surrounding Markdown without activating escape or code examples", async () => {
  const { source, tokens, reading } = await reformat(
    "Try \\[[Example]] and `[[Sample]]` then **[[A*B*C]][[Map|*Gate*]]** [guide](https://example.invalid/)",
  );
  expect(tokens).toEqual(["[[A*B*C]]", "[[Map|*Gate*]]"]);
  expect(source).toContain("**[[A*B*C]][[Map|*Gate*]]**");
  expect(source).toContain("[guide](https://example.invalid/)");
  expect(source).toContain("`[[Sample]]`");
  expect(reading.match(/zicode-note:\/\//g)).toHaveLength(2);
  expect(reading).not.toContain(wikiTitleUrl("Example"));
  expect(reading).not.toContain(wikiTitleUrl("Sample"));
});

it("does not swallow a normal link or a subsequent complete target after an incomplete opener", async () => {
  const { source, tokens } = await reformat("Try [plain](https://example.invalid/) [[unfinished [[Route~~B~~]]");
  expect(tokens).toEqual(["[[Route~~B~~]]"]);
  expect(source).toContain("[plain](https://example.invalid/)");
  expect(source).toContain("[[Route~~B~~]]");
});

it("keeps fenced code opaque, even when editing the preceding paragraph", async () => {
  const { source, tokens } = await reformat("Notes\n\n```md\n[[Map|*Gate*]]\n```");
  expect(tokens).toEqual([]);
  expect(source).toContain("```md\n[[Map|*Gate*]]\n```");
});

it("keeps a bracketed Markdown label and distinguishes odd and even backslashes", async () => {
  const { source, reading, tokens } = await reformat(
    "Try [[guide]](https://example.invalid/) \\\\[[live]] and \\[[literal]] &lbrack;&lbrack;example]]",
  );
  expect(tokens).toEqual(["[[live]]"]);
  expect(source).toContain("](https://example.invalid/)");
  expect(reading.match(/zicode-note:\/\//g)).toHaveLength(1);
  expect(reading).toContain(wikiTitleUrl("live"));
});

it("does not create an atom from empty, incomplete or multiline titles", async () => {
  const { tokens } = await reformat("See [[]] [[ |label]] [[empty]\n[[one\ntwo]] [[*real*]]");
  expect(tokens).toEqual(["[[*real*]]"]);
});

it("keeps markup and paths inside an alias as text without running them", async () => {
  const link = "[[A&amp;B|<script>text</script> D:\\notes\\day]]";
  const { tokens, source, reading } = await reformat("See " + link + " and **later**");
  expect(tokens).toEqual([link]);
  expect(source).toContain(link);
  expect(source).toContain("**later**");
  expect(reading).toContain(wikiTitleUrl("A&amp;B"));
});
