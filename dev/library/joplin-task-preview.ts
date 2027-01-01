import { fromMarkdown } from "mdast-util-from-markdown";
import { textPrefix } from "../../src/note-text";
import { compactInlineLinks } from "./links";

const parseLimit = 4096;

// Only the task body needs a plain-text summary. Keep the complete source
// for the digest, duplicate detection and link resolution on confirmation.
export function taskBodySnippet(content: string) {
  if (!content) return "";
  const source = content.length > parseLimit && content.slice(0, parseLimit).includes("](")
    ? compactInlineLinks(content) : content;
  const prefix = textPrefix(source, parseLimit);
  const clipped = prefix.length < source.length;
  const pending = fromMarkdown(prefix).children.reverse();
  const parts: string[] = [];
  // An explicit stack also handles deeply nested lists and block quotes.
  while (pending.length) {
    const node = pending.pop();
    if (!node) break;
    if ("children" in node) {
      if (node.type === "paragraph" || node.type === "heading") parts.push(" ");
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]);
    } else if (node.type === "code") {
      parts.push(" ", node.value, " ");
    } else if (node.type === "break") {
      parts.push(" ");
    } else if (node.type === "image" || node.type === "imageReference") {
      parts.push(node.alt ?? "");
    } else if (node.type === "inlineCode" || node.type === "text" || node.type === "html") {
      // A Markdown task can carry raw HTML examples. These stay plain text.
      parts.push(node.value);
    }
  }
  // A code example can still contain a literal Joplin link. As in the
  // HTML summary, omit the internal address before clipping visible text.
  const text = parts.join("")
    .replace(/\]\(:\/[\da-f]{32}(?:[# \t][^)\r\n]*)?\)/gi, "]")
    .replace(/\s+/g, " ").trim();
  return textPrefix(clipped ? text + "…" : text, 120, "…");
}
