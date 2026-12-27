import { textPrefix } from "../../src/note-text";
import { importMessage } from "./messages";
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

function literal(value: string) {
  return value.replace(/[\\[\]*_\x60]/g, "\\$&");
}

// Fold paragraph spacing only where siblings meet. Their interior may
// already contain a fenced example, including blank lines before its closer.
function joinProse(parts: string[]) {
  if (parts.length < 2) return parts[0] ?? "";
  let trailing = 0;
  return parts.map(part => {
    if (trailing && part === " ") return "";
    if (trailing && part.startsWith("\n")) {
      part = part.replace(/^\n+/, breaks => breaks.slice(0, 2 - trailing));
    }
    if (part === "\n") trailing++;
    else if (part) trailing = part.endsWith("\n\n") ? 2 : Number(part.endsWith("\n"));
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
  let tableDepth = 0;
  function render(node: Node, depth: number, verbatim: boolean, counter?: ReturnType<typeof orderedList>, table?: MarkupTable): string {
    if (++nodes > 60_000 || depth > 64) tooLarge();
    if (node.nodeType === 3 || node.nodeType === 4) {
      const text = node.nodeValue ?? "";
      preview.push(text);
      if (verbatim) return text;
      const value = literal(text.replace(/\s+/g, " "));
      return tableDepth ? value.replaceAll("<br>", "\\<br>") : value;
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
      return "(" + (alt ? literal(alt) + " · " : "") + importMessage("Media skipped") + ")";
    }
    const code = verbatim || name === "code" || name === "pre";
    const grid = !code && name === "table" ? new MarkupTable(tables) : undefined;
    const group = name === "tbody" || name === "thead" || name === "tfoot";
    if (grid) tableDepth++;
    if (name === "tr") table?.startRow(element);
    const parent = grid ?? (group || name === "tr" ? table : undefined);
    const sequence = !code && name === "ol" ? orderedList(element) : undefined;
    const pieces: string[] = [];
    for (const child of node.childNodes) {
      const part = render(child, depth + 1, code, sequence, parent);
      if (!code && (name === "ol" || name === "ul") && part === " ") continue;
      pieces.push(part);
    }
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
    if (name === "pre" || name === "code") {
      if (tableDepth && (name === "pre" || /[|\n\x60]/.test(body))) return literal(body).replaceAll("<br>", "\\<br>");
      const longest = (text.match(/\x60+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);
      const fence = "\x60".repeat(Math.max(longest + 1, name === "pre" ? 3 : 1));
      return name === "pre" ? "\n\n" + fence + "\n" + body + "\n" + fence + "\n\n" : fence + body + fence;
    }
    if (name === "a") {
      const raw = element.getAttribute("href")?.trim() ?? "";
      const href = localNoteLink?.test(raw) ? raw : link(raw);
      if (href) return "[" + text + "](" + (tableDepth ? href.replaceAll("|", "%7C") : href) + ")";
      if (element.hasAttribute("href")) unsupportedLinks++;
      return body;
    }
    if (/^h[1-6]$/.test(name)) return "\n\n" + "#".repeat(Number(name[1])) + " " + text + "\n\n";
    if (name === "b" || name === "strong") return "**" + text + "**";
    if (name === "i" || name === "em") return "*" + text + "*";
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
