const omittedTags = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "SVG", "MATH", "VIDEO", "AUDIO", "NOSCRIPT", "META", "LINK", "BASE", "BUTTON", "SELECT", "TEXTAREA"]);
const structuralTags = new Set(["HTML", "BODY", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "LI"]);
const namedColors: Record<string, string> = {
  red: "#ff0000", blue: "#0000ff", green: "#008000", purple: "#800080", orange: "#ffa500",
  black: "#000000", white: "#ffffff", gray: "#808080", grey: "#808080", yellow: "#ffff00",
};
const basicBlocks = new Set(["P", "DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "FIGURE", "FIGCAPTION"]);

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_~\[\]<>#!|]/g, "\\$&").replace(/&/g, "&amp;");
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

function rawCode(text: string, block: boolean) {
  if (!block) return text.includes("`") ? escapeMarkdown(text) : `\`${text}\``;
  let fenceLength = 3;
  for (const match of text.matchAll(/`+/g)) fenceLength = Math.max(fenceLength, match[0].length + 1);
  const fence = "`".repeat(fenceLength);
  return `\n\n${fence}\n${text}${text.endsWith("\n") ? "" : "\n"}${fence}\n\n`;
}

export function noteHtmlToMarkdown(html: string): { markdown: string; simplified: boolean } {
  if (html.length > 1_000_000) return { markdown: "", simplified: true };
  const template = document.createElement("template");
  // Template contents remain inert, including clipboard references to remote images.
  template.innerHTML = html;
  let simplified = false;
  function children(node: Node, depth: number): string {
    return Array.from(node.childNodes, (child) => convert(child, depth + 1)).join("");
  }
  function table(element: HTMLTableElement, depth: number) {
    const rows = Array.from(element.rows);
    const columns = rows.reduce((widest, row) => Math.max(widest, row.cells.length), 0);
    if (!columns) return "";
    if (columns * rows.length > 32_768) {
      // Keep a large, ragged clipboard table readable without expanding all its empty cells.
      simplified = true;
      return rows.map((row) => Array.from(row.cells, (cell) => children(cell, depth).trim()).join(" · ")).join("\n");
    }
    if (rows.some((row) => Array.from(row.cells).some((cell) => cell.colSpan > 1 || cell.rowSpan > 1))) {
      simplified = true;
    }
    const lines = rows.map((row) =>
      `| ${Array.from({ length: columns }, (_, column) => {
        const cell = row.cells[column];
        return cell ? children(cell, depth).trim().replace(/\n+/g, "<br>") : "";
      }).join(" | ")} |`,
    );
    lines.splice(1, 0, `|${"---|".repeat(columns)}`);
    return `\n\n${lines.join("\n")}\n\n`;
  }
  function list(element: Element, depth: number, ordered: boolean) {
    const start = Number(element.getAttribute("start")) || 1;
    const lines = Array.from(element.children).filter((item) => item.tagName === "LI").map((item, index) => {
      const check = item.querySelector('input[type="checkbox"]');
      const label = children(item, depth).trim().replace(/\n+/g, " ");
      if (item.querySelector("ol, ul")) simplified = true;
      const prefix = check ? `- [${check.hasAttribute("checked") ? "x" : " "}]` : ordered ? `${start + index}.` : "-";
      return `${prefix} ${label}`;
    });
    return `\n\n${lines.join("\n")}\n\n`;
  }
  function convert(node: Node, depth: number): string {
    if (depth > 80) { simplified = true; return ""; }
    if (node.nodeType === Node.TEXT_NODE) return escapeMarkdown((node.textContent ?? "").replace(/\s+/g, " "));
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as HTMLElement;
    const tag = element.tagName.toUpperCase();
    if (omittedTags.has(tag) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      simplified = true;
      return "";
    }
    if (tag === "INPUT") {
      if (element.getAttribute("type") !== "checkbox" || !element.closest("li")) simplified = true;
      return "";
    }
    if (tag === "PRE") {
      return rawCode(element.textContent ?? "", true);
    }
    if (tag === "CODE") {
      const code = element.textContent ?? "";
      if (code.includes("`")) simplified = true;
      return rawCode(code, false);
    }
    if (tag === "TABLE") return table(element as HTMLTableElement, depth);
    if (tag === "UL" || tag === "OL") return list(element, depth, tag === "OL");
    if (tag === "BR") return "\n";
    if (tag === "HR") return "\n\n---\n\n";
    if (Array.from(element.attributes).some((attribute) =>
      attribute.name.startsWith("on") || ["srcset", "target", "download", "contenteditable"].includes(attribute.name),
    )) simplified = true;
    const inline = children(element, depth);
    const color = clipboardColor(element);
    const body = color && inline.trim()
      ? inline.split("\n").map((line) => line.trim() ? `<span style="color:${color}">${line}</span>` : line).join("\n")
      : inline;
    if (element.hasAttribute("style") &&
        (!color || (element.style.length > 1))) simplified = true;
    if (tag === "A" || tag === "IMG") {
      const image = tag === "IMG";
      const url = clipboardUrl(element.getAttribute(image ? "src" : "href"), image);
      const label = image ? escapeMarkdown(element.getAttribute("alt") ?? "") : body;
      if (!url) { simplified = true; return label; }
      return `${image ? "!" : ""}[${label || (image ? "" : escapeMarkdown(url))}](${url})`;
    }
    if (/^H[1-6]$/.test(tag)) return `\n\n${"#".repeat(Number(tag[1]))} ${body.trim()}\n\n`;
    if (tag === "BLOCKQUOTE") return `\n\n${body.trim().split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
    const wrapper = /^(B|STRONG)$/.test(tag) ? "**" : /^(EM|I)$/.test(tag) ? "*" : /^(DEL|S|STRIKE)$/.test(tag) ? "~~" : null;
    if (wrapper) return body.trim() ? `${wrapper}${body.trim()}${wrapper}` : body;
    if (basicBlocks.has(tag)) return `\n\n${body.trim()}\n\n`;
    if (!structuralTags.has(tag) && tag !== "SPAN" && tag !== "FONT") simplified = true;
    return body;
  }

  return { markdown: children(template.content, 0).trim(), simplified };
}
