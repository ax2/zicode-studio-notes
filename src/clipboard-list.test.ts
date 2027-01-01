import { getLocale, setLocale } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { noteHtmlToMarkdown } from "./note-html-paste";
import { renderNoteMarkdown } from "./note-markdown";

function paste(html: string) {
  const { markdown, simplified } = noteHtmlToMarkdown(html);
  const view = document.createElement("template");
  view.innerHTML = renderNoteMarkdown(markdown);
  const page = view.content;
  const lines = Array.from(page.querySelectorAll("li,p"), node => node.textContent?.trim());
  const states = Array.from(page.querySelectorAll("li"), item => item.querySelector("input")?.checked);
  return { markdown, simplified, page, lines, states };
}

const checked = '<input type="checkbox" checked>';
const todo = '<input type="checkbox">';

it("keeps nested tasks separate from a parent and preserves links", () => {
  const { markdown, simplified, lines, states, page } = paste("<ul><li>Tickets<ul><li>" + checked +
    "<a href='https://example.invalid/book'>Book</a></li><li>" + todo + "Collect</li></ul></li><li>Pack</li></ul>");
  expect(states).toEqual([undefined, true, false, undefined]);
  expect(lines).toEqual(["Tickets", "Book", "Collect", "Pack"]);
  expect(markdown).toContain("- [x] [Book](https://example.invalid/book)\n- [ ] Collect");
  expect(page.querySelectorAll("input:disabled")).toHaveLength(2);
  expect(page.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/book");
  expect(simplified).toBe(true);
});

it.each([
  "<p><br></p>", "<span> </span><br>", "<style>omit</style>",
  '<label><input type="checkbox" form="outside"></label>', '<input type="checkbox" checked>',
])("does not transfer an empty parent marker to its first child after %s", prefix => {
  const html = `<ol start="4"><li>${prefix}<ul><li><input type="checkbox">北站</li><li>南站</li></ul></li><li>出站</li></ol>`;
  const { lines, states } = paste(html);
  expect(lines).toEqual(["北站", "南站", "5. 出站"]);
  expect(states).toEqual([false, undefined]);
});

it("keeps a parent's own pending state when both descendants are done", () => {
  const { states, lines } = paste("<ul><li><p>" + todo + "Plan</p><div><ul><li>" + checked +
    "Print</li><li><label>" + checked + "Book</label></li></ul></div></li></ul>");
  expect(lines).toEqual(["Plan", "Print", "Book"]);
  expect(states).toEqual([false, true, true]);
});

it("does not duplicate an item consisting only of a child list", () => {
  const { states, lines } = paste("<ul><li><div><ul><li>" + todo + "Ask</li></ul></div></li></ul>");
  expect(lines).toEqual(["Ask"]);
  expect(states).toEqual([false]);
});

it.each([
  "hidden", 'aria-hidden="true"', 'style="display:none"', 'style="visibility:hidden"', 'style="visibility:collapse"',
  'hidden="until-found"', 'aria-hidden="TRUE"', 'style="DISPLAY:NONE"',
])("ignores a hidden checkbox or wrapper in case %#", attribute => {
  const result = paste("<ul><li><input checked type=checkbox " + attribute + ">One</li>" +
    "<li><span " + attribute + ">" + checked + "omit</span>Two</li>" +
    "<li><span " + attribute + ">" + checked + "</span>" + todo + "Three</li></ul>");
  expect(result.states).toEqual([undefined, undefined, false]);
  expect(result.lines).toEqual(["One", "Two", "Three"]);
  expect(result.simplified).toBe(true);
});

it.each([
  "<form><ul><li>" + checked + "Item</li></ul></form>",
  "<ul><li>Item" + checked + "</li></ul>",
  "<ul><li><button>" + checked + "</button>Item</li></ul>",
  "<ul><li><form>" + checked + "</form>Item</li></ul>",
  "<ul><li><span>Item</span><label>" + checked + "</label></li></ul>",
  "<ul><li><input type='checkbox' checked form='order'>Item</li></ul>",
])("does not infer task state from other controls in case %#", html => {
  const { states, lines, simplified } = paste(html);
  expect(states).toEqual([undefined]);
  expect(lines).toEqual(["Item"]);
  expect(simplified).toBe(true);
});

it("keeps the first visible checkbox only, never the value, handler or hidden field", () => {
  const result = paste("<ul><li> <!--a--><p><label><span><input type='CHECKBOX' disabled name='omit' " +
    "onclick='omit()' value='omit'></span> <strong>Train</strong></label></p>" + checked +
    "</li><li><input type='hidden' value='omit'>Other</li></ul>");
  expect(result.states).toEqual([false, undefined]);
  expect(result.markdown).toBe("- [ ] **Train**\n- Other");
  expect(result.page.querySelector("strong")?.textContent).toBe("Train");
  expect(result.simplified).toBe(true);
});

it("keeps ordinary checklists editable and does not convert plain labels or code into tasks", () => {
  const result = paste("<ul><li>" + checked + "Check</li><li>" + todo +
    "Print</li><li>[x] Example</li><li><code>[ ] Demo</code></li></ul>");
  expect(result.states).toEqual([true, false, undefined, undefined]);
  expect(result.lines).toEqual(["Check", "Print", "[x] Example", "[ ] Demo"]);
  expect(result.simplified).toBe(false);
});

it("preserves numbered tasks, explicit jumps and each nested counter", () => {
  const result = paste("<ol start='7'><li>Water</li><li value='12'>" + checked +
    "Umbrella<ol reversed><li>North</li><li>South</li></ol></li><li>Coat</li></ol>");
  expect(result.lines).toEqual(["7. Water", "12. Umbrella", "2. North", "1. South", "13. Coat"]);
  expect(result.markdown).toContain("- [x] 12\\. Umbrella");
  expect(result.page.querySelectorAll("input:checked")).toHaveLength(1);
});

it("counts visible reversed steps and respects zero, signed starts and invalid values", () => {
  const result = paste("<ol reversed><li>A</li><li style='display:none'>X</li><li value='-2'>B</li><li>C</li></ol>" +
    "<ol start='0'><li>D</li><li value='2x'>E</li></ol>");
  expect(result.lines).toEqual(["3. A", "-2. B", "-3. C", "0. D", "1. E"]);
});

it("resumes numbering after a task or an empty item", () => {
  const result = paste("<ol><li>One</li><li>" + todo + "Two</li><li></li><li>Four</li></ol>");
  expect(result.lines).toEqual(["One", "2. Two", "4. Four"]);
  expect(result.states).toEqual([undefined, false]);
});

it("keeps simple sequential and invalid counters as ordinary Markdown", () => {
  const result = paste("<ol start='2x'><li>One</li><li value='bad'>Two</li></ol><ul><li>Three</li></ul>");
  expect(result.markdown).toBe("1. One\n2. Two\n\n- Three");
  expect(result.simplified).toBe(false);
});

it("keeps fenced examples isolated from the list marker and live tasks", () => {
  const result = paste("<ul><li>" + todo + "Commands<pre>- [x] demo<br>[example](https://example.invalid/)</pre>" +
    "<ul><li>" + checked + "Run</li></ul></li></ul>");
  expect(result.states).toEqual([false, true]);
  expect(result.page.querySelector("code")?.textContent).toBe("- [x] demo\n[example](https://example.invalid/)");
  expect(result.page.querySelector("a")).toBeNull();
});

it.each([
  ["zh-CN", "代码块"],
  ["en", "Code block"],
] as const)("keeps both states for unlabeled code tasks in %s", (locale, label) => {
  const previous = getLocale();
  try {
    setLocale(locale);
    const result = paste("<ul><li>" + checked + "<pre><code># one<br><br>  - [ ] demo</code></pre></li>" +
      "<li><label>" + todo + "</label><code>\x60\x60\x60<br>[test](https://example.invalid)</code>After</li>" +
      "<li>" + checked + "Run</li></ul>");
    expect(result.lines).toEqual([label, label, "After", "Run"]);
    expect(result.states).toEqual([true, false, true]);
    expect(result.markdown).toContain("- [x] " + label + "\n\x60\x60\x60\n");
    expect(result.markdown).toContain("- [ ] " + label + "\n\x60\x60\x60\x60\n");
    expect(result.page.querySelector("a, h1")).toBeNull();
    expect(Array.from(result.page.querySelectorAll("pre code"), code => code.textContent)).toEqual([
      "# one\n\n  - [ ] demo", "\x60\x60\x60\n[test](https://example.invalid)",
    ]);
  } finally {
    setLocale(previous);
  }
});

it("uses existing step numbers and task text, without labeling plain or skipped code", () => {
  const block = "<pre>run</pre>";
  const result = paste("<ol start='7'><li>" + todo + block + "</li><li>Next</li></ol>" +
    "<ul><li>" + checked + "Named" + block + "</li><li>" + block + "</li>" +
    "<li><input hidden checked type=checkbox>" + block + "</li></ul>" +
    "<form><ul><li>" + checked + block + "</li></ul></form>");
  expect(result.lines).toEqual(["7.", "8. Next", "Named"]);
  expect(result.page.querySelectorAll("pre code")).toHaveLength(5);
  expect(Array.from(result.page.querySelectorAll("input"), task => task.checked)).toEqual([false, true]);
});

it("does not attach an explicit number to a fence or activate its contents", () => {
  const result = paste("<ol start='7'><li><pre>[example](https://example.invalid/)</pre></li><li>Done</li></ol>");
  expect(result.page.querySelector("code")?.textContent).toBe("[example](https://example.invalid/)");
  expect(result.page.querySelector("a")).toBeNull();
  expect(result.lines).toEqual(["7.", "8. Done"]);
});

it.each(["2026. Winter", "- Pack", "12. Noon"])("never uses note text to decide that %s belongs to a child", label => {
  const result = paste("<ul><li>" + todo + label + "<ul><li>" + checked + "Done</li></ul></li></ul>");
  expect(result.lines).toEqual([label, "Done"]);
  expect(result.states).toEqual([false, true]);
});

it("keeps a visible checkbox following a hidden input without retaining the input value", () => {
  const result = paste("<ul><li><input type='hidden' value='omit'>" + todo + "Bring water</li></ul>");
  expect(result.markdown).toBe("- [ ] Bring water");
  expect(result.simplified).toBe(true);
});

it("does not inspect a deeply wrapped control beyond the paste limit", () => {
  const result = paste("<ul><li>" + "<span>".repeat(85) + checked + "</span>".repeat(85) + "Bring water</li></ul>");
  expect(result.markdown).toBe("- Bring water");
  expect(result.simplified).toBe(true);
});

it("does not inherit a form task from a child-only item with signed numbers", () => {
  const result = paste("<form><ul><li><div><ol start='-5'><li>" + checked + "Move</li></ol></div></li></ul></form>");
  expect(result.markdown).toBe("-5\\. Move");
  expect(result.states).toEqual([]);
});
