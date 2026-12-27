import { codeLines, pastedCode } from "./clipboard-code";
import { listStart, orderedList } from "./markup-list";

const omittedTags = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "SVG", "MATH", "VIDEO", "AUDIO", "NOSCRIPT", "CANVAS", "TITLE", "META", "LINK", "BASE", "BUTTON", "SELECT", "TEXTAREA"]);
const structuralTags = new Set(["HTML", "BODY", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "LI"]);
const namedColors: Record<string, string> = {
  red: "#ff0000", blue: "#0000ff", green: "#008000", purple: "#800080", orange: "#ffa500",
  black: "#000000", white: "#ffffff", gray: "#808080", grey: "#808080", yellow: "#ffff00",
};
const basicBlocks = new Set(["P", "DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "FIGURE", "FIGCAPTION"]);

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_~\[\]<>#!|]/g, "\\$&").replace(/&/g, "&amp;");
}

// A text node can begin a line or finish a number split across spans.
// Escape the source only, before adding real list markers and dividers.
function prose(text: string) {
  return escapeMarkdown(text.replace(/\s+/g, " "))
    .replace(/^(\s*)(?=[+-](?:\s|$)|-{2,}\s*$)/, "$1\\")
    .replace(/^(\s*\d*)\.(?=\s|$)/, "$1\\.");
}

function clipboardUrl(raw: string | null, image = false) {
  if (!raw || !/^(?:https?:\/\/|mailto:)/i.test(raw)) return null;
  for (const character of raw) {
    const code = character.charCodeAt(0);
    if (code <= 32 || code === 127) return null;
  }
  try {
    const url = new URL(raw);
    if (url.username || url.password || (image && url.protocol === "mailto:")) return null;
    return url.href.replace(/[()]/g, (part) => `%${part.charCodeAt(0).toString(16)}`).replace(/[*_~]/g, "\\$&");
  } catch {
    return null;
  }
}

function clipboardColor(element: HTMLElement) {
  const value = (element.style.color || element.getAttribute("color") || "").trim().toLowerCase();
  if (Object.hasOwn(namedColors, value)) return namedColors[value];
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(value);
  if (short) return `#${short.slice(1).map((part) => part.repeat(2)).join("")}`;
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(value);
  if (!rgb || rgb.slice(1).some((part) => Number(part) > 255)) return null;
  return `#${rgb.slice(1).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
}

export function noteHtmlToMarkdown(html: string): { markdown: string; simplified: boolean } {
  if (html.length > 1_000_000) return { markdown: "", simplified: true };
  const template = document.createElement("template");
  // Template contents remain inert, including clipboard references to remote images.
  template.innerHTML = html;
  let simplified = false;
  function wrapInline(text: string, open: string, close = open) {
    // Emphasis or color around the fence would turn example links into live links.
    if (/^\x60{3,}\n/m.test(text)) {
      simplified = true;
      return text;
    }
    return text.split("\n").map(line => {
      const body = line.trim();
      return body ? line.replace(body, () => open + body + close) : line;
    }).join("\n");
  }
  function hidden(node: Element) {
    const element = node as HTMLElement;
    const skip = element.hasAttribute("hidden") || element.getAttribute("aria-hidden")?.toLowerCase() === "true" ||
      (element.tagName === "INPUT" && element.getAttribute("type")?.toLowerCase() === "hidden") ||
      element.style?.display.toLowerCase() === "none" || /^(hidden|collapse)$/i.test(element.style?.visibility);
    if (skip) simplified = true;
    return skip;
  }
  function code(element: Element, text: string, block: boolean) {
    // A table cell cannot contain a fence or an unescaped column separator.
    if ((block || text.includes("|")) && element.closest("table")) {
      simplified = true;
      return escapeMarkdown(text);
    }
    return pastedCode(text, block);
  }
  function children(node: Node, depth: number): string {
    const parts: string[] = [];
    for (let child = node.firstChild; child; child = child.nextSibling) {
      let part: string;
      if (child.nodeName === "CODE") {
        // Adjacent markers merge in Markdown. Group highlighted tokens
        // before adding delimiters so there are no stray backticks.
        const first = child as Element;
        let text = convert(child, depth + 1, true);
        while (child.nextSibling?.nodeName === "CODE") {
          child = child.nextSibling;
          text += convert(child, depth + 1, true);
        }
        part = code(first, text, text.includes("\n"));
      } else part = convert(child, depth + 1, false);
      // Merge only generated paragraph breaks, never those inside a block.
      if (parts.at(-1)?.endsWith("\n\n")) {
        if (part === " ") continue;
        if (part.startsWith("\n\n")) part = part.slice(2);
      }
      if (parts.at(-1)?.endsWith(" ") && part.startsWith(" ")) part = part.slice(1);
      if (part) parts.push(part);
    }
    return parts.join("");
  }
  function table(element: HTMLTableElement, depth: number) {
    const rows = Array.from(element.rows).filter(row => !hidden(row) && !(row.parentElement && hidden(row.parentElement)));
    const value = (cell?: HTMLTableCellElement) => cell && !hidden(cell) ? children(cell, depth).trim() : "";
    const columns = rows.reduce((widest, row) => Math.max(widest, row.cells.length), 0);
    if (!columns) return "";
    if (columns * rows.length > 32_768) {
      // Keep a large, ragged clipboard table readable without expanding all its empty cells.
      simplified = true;
      return rows.map((row) => Array.from(row.cells, value).join(" · ")).join("\n");
    }
    if (rows.some((row) => Array.from(row.cells).some((cell) => cell.colSpan > 1 || cell.rowSpan > 1))) {
      simplified = true;
    }
    const lines = rows.map((row) =>
      `| ${Array.from({ length: columns }, (_, column) => {
        return value(row.cells[column]).replace(/\n+/g, "<br>");
      }).join(" | ")} |`,
    );
    lines.splice(1, 0, `|${"---|".repeat(columns)}`);
    return `\n\n${lines.join("\n")}\n\n`;
  }
  const tasks = new WeakSet<Element>();
  function list(element: Element, depth: number, ordered: boolean) {
    const counter = ordered ? orderedList(element, hidden) : undefined;
    const lines: string[] = [];
    for (const item of element.children) {
      if (item.tagName !== "LI" || hidden(item)) continue;
      const start = listStart(item, hidden, 80 - depth);
      const check = start?.checkbox?.hasAttribute("form") ? undefined : start?.checkbox;
      if (check) tasks.add(check);
      const body = children(item, depth).trim();
      const nested = item.querySelector("ol,ul");
      const fenced = /^\x60{3,}\n/m.test(body);
      const number = counter?.(item, !!check || !!nested || fenced || !body);
      if (!body) continue;
      // The preview is flat. Keep each child on its own line, even if
      // the parent contains no label to attach a separate marker to.
      if (nested) {
        simplified = true;
        if (start?.nested) {
          lines.push(body);
          continue;
        }
      }
      const prefix = check ? "- [" + (check.hasAttribute("checked") ? "x" : " ") + "] " + (number ?? "") : number ?? "- ";
      if (/^\x60{3,}\n/.test(body)) {
        if (number || check) lines.push(prefix.trimEnd());
        lines.push(body);
      } else lines.push(prefix + (nested || fenced ? body : body.replace(/\n+/g, " ")));
    }
    return lines.length ? "\n\n" + lines.join("\n") + "\n\n" : "";
  }
  function convert(node: Node, depth: number, verbatim: boolean): string {
    if (depth > 80) { simplified = true; return ""; }
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      return verbatim ? text : prose(text);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as HTMLElement;
    const tag = element.tagName.toUpperCase();
    if (omittedTags.has(tag) || element.namespaceURI !== "http://www.w3.org/1999/xhtml" || hidden(element)) {
      simplified = true;
      return "";
    }
    if (tag === "INPUT") {
      if (!tasks.has(element)) simplified = true;
      return "";
    }
    if (tag === "BR") return "\n";
    if (verbatim || tag === "PRE") {
      if (tag === "A" || tag === "IMG") simplified = true;
      const text = codeLines(element, child => convert(child, depth + 1, true));
      return verbatim ? text : code(element, text, true);
    }
    if (tag === "TABLE") return table(element as HTMLTableElement, depth);
    if (tag === "UL" || tag === "OL") return list(element, depth, tag === "OL");
    if (tag === "HR") return "\n\n---\n\n";
    if (Array.from(element.attributes).some((attribute) =>
      attribute.name.startsWith("on") || ["srcset", "target", "download", "contenteditable"].includes(attribute.name),
    )) simplified = true;
    const inline = children(element, depth);
    const color = clipboardColor(element);
    const body = color ? wrapInline(inline, `<span style="color:${color}">`, "</span>") : inline;
    if (element.hasAttribute("style") &&
        (!color || (element.style.length > 1))) simplified = true;
    if (tag === "A" || tag === "IMG") {
      const image = tag === "IMG";
      const url = clipboardUrl(element.getAttribute(image ? "src" : "href"), image);
      const label = image ? escapeMarkdown(element.getAttribute("alt") ?? "") : body;
      if (!url) { simplified = true; return label; }
      if (image) return `![${label}](${url})`;
      return wrapInline(label || escapeMarkdown(url), "[", `](${url})`);
    }
    if (/^H[1-6]$/.test(tag)) return `\n\n${"#".repeat(Number(tag[1]))} ${body.trim()}\n\n`;
    if (tag === "BLOCKQUOTE") return `\n\n${body.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
    const wrapper = /^(B|STRONG)$/.test(tag) ? "**" : /^(EM|I)$/.test(tag) ? "*" : /^(DEL|S|STRIKE)$/.test(tag) ? "~~" : null;
    if (wrapper) return wrapInline(body, wrapper);
    if (basicBlocks.has(tag)) return `\n\n${body.trim()}\n\n`;
    if (!structuralTags.has(tag) && tag !== "SPAN" && tag !== "FONT") simplified = true;
    return body;
  }

  // An inline selection may be pasted directly between two words.
  const text = children(template.content, 0);
  const markdown = text.includes("\n") || !text.trim() ? text.trim() : text;
  return { markdown, simplified };
}
