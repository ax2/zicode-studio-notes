import { textPrefix } from "../../src/note-text";
import { importMessage } from "./messages";
import { codeParts, proseParts } from "./markup-code";
import { hidden, listItem, orderedList } from "./markup-list";
import { MarkupTable } from "./markup-table";
import { tooLarge } from "./model";

const omit = new Set([
  "base", "head", "link", "meta", "script", "style", "title", "template", "noscript", "svg", "math",
  "iframe", "object", "embed", "canvas", "input", "button", "select", "textarea", "audio", "video",
]);
const blocks = new Set(["p", "section", "article", "main", "header", "footer", "aside", "figure", "blockquote"]);
const breakLine = new Set(["div", "tr", "address", "figcaption", "dt", "dd"]);

function link(raw: string | null) {
  if (!raw || !/^https?:\/\//i.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return;
    return url.href.replaceAll("(", "%28").replaceAll(")", "%29");
  } catch {
    return;
  }
}

// Escape source text before adding real headings, tasks, links or lists.
// A new text node can follow a break or finish a number split across spans.
function literal(value: string, inTable = false) {
  const text = value
    .replace(/[\\[\]*_~\x60]|&(?=(?:amp|lt|gt|quot|apos);)|!$/g, "\\$&")
    .replace(/^(\s*)(?=>|#{1,6}(?:\s|$)|[+-](?:\s|$)|--)/, "$1\\")
    .replace(/^(\s*\d*)\.(?=\s|$)/, "$1\\.");
  // MarkupTable escapes pipes when it knows the cell boundaries.
  return inTable ? text.replaceAll("<br>", "\\<br>") : text.replaceAll("|", "\\|");
}

// Keep word separators outside the Markdown delimiters, including nested spans.
function wrapInline(value: string, open: string, close = open) {
  const text = value.trim();
  return text ? value.replace(text, () => open + text + close) : value;
}

// The reader handles inline Markdown inside a quote. Keep generated block
// syntax at the top level so code stays copyable and tables stay navigable.
function quoteParagraphs(text: string) {
  const lines = text.split("\n");
  let fence = "", previous = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (line === fence) fence = "";
      continue;
    }
    if (/^\x60{3,}$/.test(line)) {
      fence = line;
      continue;
    }
    if (!line || /^(?:\||#{1,6} |[-+] |\d+\. )/.test(line)) continue;
    if (previous >= 0 && previous === i - 2 && !lines[i - 1]) lines[i - 1] = ">";
    lines[i] = "> " + line;
    previous = i;
  }
  return lines.join("\n");
}

// Fold paragraph spacing only where siblings meet. Their interior may
// already contain a fenced example, including blank lines before its closer.
function joinProse(parts: string[]) {
  if (parts.length < 2) return parts[0] ?? "";
  let trailing = 0, space = false;
  return parts.map(part => {
    if (trailing && part === " ") return "";
    if (space && part.startsWith(" ")) part = part.slice(1);
    if (trailing && part.startsWith("\n")) {
      part = part.replace(/^\n+/, breaks => breaks.slice(0, 2 - trailing));
    }
    if (part === "\n") trailing++;
    else if (part) trailing = part.endsWith("\n\n") ? 2 : Number(part.endsWith("\n"));
    if (part) space = part.endsWith(" ");
    return part;
  }).join("");
}

// Read from a detached template or a parsed ENML document. No source
// element, attribute, script or stylesheet is inserted into the application.
export function convertMarkup(root: DocumentFragment | Element, localNoteLink?: RegExp) {
  // Capture visible text during the same traversal. Stripping Markdown later
  // can remove literal code or spend the entire preview on a link destination.
  const preview: string[] = [];
  let media = 0, encrypted = 0, unsupportedLinks = 0, nodes = 0;
  const tables = { remaining: 32_768, simplified: false };
  let tableDepth = 0, strikeDepth = 0;
  function formatCode(body: string, pre = false) {
    const block = pre || body.includes("\n");
    if (tableDepth && (block || /[|\x60]/.test(body))) return literal(body, true);
    if (!block && !body.trim()) return body;
    const longest = (body.match(/\x60+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);
    if (block) {
      const fence = "\x60".repeat(Math.max(longest + 1, 3));
      return "\n\n" + fence + "\n" + body + "\n" + fence + "\n\n";
    }
    // A Markdown code span drops one padding space from each side. Keep
    // the original spaces and prevent literal ticks merging with the fence.
    const pad = body.startsWith("\x60") || body.endsWith("\x60") ||
      (body.startsWith(" ") && body.endsWith(" ")) ? " " : "";
    const fence = "\x60".repeat(Math.max(longest + 1, pad ? 2 : 1));
    const span = fence + pad + body + pad + fence;
    return strikeDepth ? wrapInline(span, "~~") : span;
  }
  function render(node: Node, depth: number, verbatim: boolean, counter?: ReturnType<typeof orderedList>, table?: MarkupTable): string {
    if (++nodes > 60_000 || depth > 64) tooLarge();
    if (node.nodeType === 3 || node.nodeType === 4) {
      const text = node.nodeValue ?? "";
      preview.push(text);
      if (verbatim) return text;
      const value = literal(text.replace(/\s+/g, " "), tableDepth > 0);
      return strikeDepth ? wrapInline(value, "~~") : value;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return "";
    const element = node as Element;
    const name = element.localName?.toLowerCase() ?? "";
    const cell = name === "td" || name === "th";
    if (omit.has(name) || (name && hidden(element))) {
      if (cell) table?.cell(element, "");
      return "";
    }
    const boundary = blocks.has(name) || breakLine.has(name) || cell || /^(?:h[1-6]|li|pre|br|hr)$/.test(name);
    if (boundary) preview.push(" ");
    if (name === "br" && tableDepth && !verbatim) return "<br>";
    if (name === "br" || name === "hr") return "\n";
    if (name === "en-todo") {
      const check = element.getAttribute("checked") === "true" ? "[x] " : "[ ] ";
      preview.push(check);
      return "- " + check;
    }
    if (name === "en-crypt") {
      encrypted++;
      const label = "(" + importMessage("Encrypted section skipped") + ")";
      preview.push(label);
      return label;
    }
    if (name === "img" || name === "en-media" || name === "picture") {
      preview.push(" ", importMessage("Media skipped"), " ");
      media++;
      const alt = element.getAttribute("alt")?.trim();
      return "(" + (alt ? literal(alt, tableDepth > 0) + " · " : "") + importMessage("Media skipped") + ")";
    }
    const code = verbatim || name === "code" || name === "pre";
    const grid = !code && name === "table" ? new MarkupTable(tables) : undefined;
    const group = name === "tbody" || name === "thead" || name === "tfoot";
    if (grid) tableDepth++;
    if (name === "tr") table?.startRow(element);
    const parent = grid ?? (group || name === "tr" ? table : undefined);
    const sequence = !code && name === "ol" ? orderedList(element) : undefined;
    // Keep generated list markers, table dividers and line breaks outside the strikethrough.
    const deleted = name === "del" || name === "s" || name === "strike";
    if (deleted) strikeDepth++;
    function read(child: Node, raw: boolean) {
      const part = render(child, depth + 1, raw, sequence, parent);
      return !code && (name === "ol" || name === "ul") && part === " " ? "" : part;
    }
    const pieces = code ? codeParts(node, read) : proseParts(node, read, formatCode);
    if (deleted) strikeDepth--;
    const body = code ? pieces.join("") : joinProse(pieces);
    if (boundary) preview.push(" ");
    if (verbatim) return body;
    const text = body.trim();
    if (grid) {
      tableDepth--;
      return joinProse([text ? "\n\n" + text + "\n\n" : "", grid.finish(tableDepth > 0)]);
    }
    if (group) table?.endGroup();
    if (cell && table?.cell(element, text)) return "";
    if (name === "li") return listItem(element, text, counter);
    if (!text && !(name === "pre" && body)) return body;
    if (name === "pre" || name === "code") return formatCode(body, name === "pre");
    if (name === "a") {
      const raw = element.getAttribute("href")?.trim() ?? "";
      const href = localNoteLink?.test(raw) ? raw : link(raw);
      if (href) return wrapInline(body, "[", "](" + (tableDepth ? href.replaceAll("|", "%7C") : href) + ")");
      if (element.hasAttribute("href")) unsupportedLinks++;
      return body;
    }
    if (/^h[1-6]$/.test(name)) return "\n\n" + "#".repeat(Number(name[1])) + " " + text + "\n\n";
    if (name === "b" || name === "strong") return wrapInline(body, "**");
    if (name === "i" || name === "em") return wrapInline(body, "*");
    if (name === "blockquote" && !tableDepth) return "\n\n" + quoteParagraphs(text) + "\n\n";
    if (name === "ol" || name === "ul" || blocks.has(name)) return "\n\n" + text + "\n\n";
    if (name === "td" || name === "th") return text + "  ";
    if (breakLine.has(name)) return "\n" + text + "\n";
    return body;
  }
  const content = render(root, 0, false).trim();
  const visible = preview.join("").replace(/\s+/g, " ").trim();
  // A literal Markdown example may include an internal ID. Omit that
  // destination before clipping so the snippet never ends halfway through it.
  const summary = localNoteLink ? visible.replace(/\]\((:[^()\s]+)\)/g,
    (value, href) => localNoteLink.test(href) ? "]" : value) : visible;
  const previewText = textPrefix(summary, 120, "…");
  return { content, previewText, media, encrypted, unsupportedLinks, simplifiedTables: tables.simplified };
}

export function readHtml(text: string, localNoteLink?: RegExp) {
  const template = document.createElement("template");
  template.innerHTML = text;
  const title = template.content.querySelector("title")?.textContent?.replace(/\s+/g, " ").trim();
  return { title, ...convertMarkup(template.content, localNoteLink) };
}
