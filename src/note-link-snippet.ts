import { createFenceTracker } from "./markdown-fences";
import { textPrefix } from "./note-text";

// Only remove paired formatting in prose. Identifiers can contain several
// underscore runs, and the URL may be cut off by the host's snippet limit.
function prose(text: string) {
  return text.replace(/\[([^\]]*)\]\((?:[^()\\]|\\.|\([^()]*\))*(?:\)|$)/g, "$1")
    .replace(/(\*{1,2}|~~)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}_])(_{1,2})(\S(?:.*?\S)?)\1(?![\p{L}\p{N}_])/gu, "$2");
}

function inlineText(line: string) {
  // Protect inline code even inside a label. Escape the marker itself and
  // use indices because a discarded destination can also contain a span.
  const spans: string[] = [];
  const masked = line.replace(/\uE000|(?<!\x60)(\x60+)(?!\x60)(.+?)(?<!\x60)\1(?!\x60)/g,
    (match, _ticks, code) => "\uE000" + (spans.push(code ?? match) - 1) + "\uE000");
  return prose(masked).replace(/\uE000(\d+)\uE000/g, (_, index) => spans[index]);
}

// Use only the existing short summary, never open a candidate note.
export function linkSnippet(snippet = "") {
  const fence = createFenceTracker({ markDelimiters: true });
  const lines = textPrefix(snippet, 120).split(/\r?\n/).map(line => {
    const kind = fence(line);
    if (kind === "delimiter") return "";
    if (kind || /^(?: {4}|\t)/.test(line)) return line;
    return inlineText(line.replace(/^ {0,3}(?:#{1,6}|[-*+])\s+/, ""));
  });
  return textPrefix(lines.join(" ").replace(/\s+/g, " ").trim(), 48, "…");
}
