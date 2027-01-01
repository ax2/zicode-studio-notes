import type { Definition, ImageReference, LinkReference, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { markdownProse } from "../../src/markdown-prose";
import { noteBytes, tooLarge } from "./model";

interface Target {
  definition: Definition;
  suffix: string;
  uses: number;
  linked: number;
  keep: boolean;
}

interface Reference {
  target: Target;
  next: number;
  label?: string;
}

// Preserve formatting and escaped brackets. Use the same label rules as
// inline imports for nested brackets, including code inside a label.
function labelOf(link: LinkReference, text: string) {
  const start = link.position?.start.offset;
  const end = link.children.at(-1)?.position?.end.offset;
  if (start === undefined || end === undefined || text[end] !== "]") return;
  // Leave footnotes and the suffix of an escaped [label][id] literal.
  if (link.identifier.startsWith("^") || (link.referenceType === "shortcut" && text[start - 1] === "]")) return;
  const label = text.slice(start, end + 1);
  if (label.includes("![")) return;
  if (!/[[\]]/.test(label.slice(1, -1))) return label;
  return markdownProse([label + "()"]).links(0, 0)?.(0)?.label;
}

// A reference may precede its definition. Match at exact source positions
// so code, escaped text, images and the existing wiki syntax stay separate.
export function referenceLinks(content: string) {
  if (!content.includes("]:")) return;
  const tree = fromMarkdown(content);
  const definitions = new Map<string, Target>();
  const protectedRows = new Set<number>();
  const uses: (LinkReference | ImageReference)[] = [];
  function visit(node: RootContent, top = false) {
    if (node.type === "imageReference" || node.type === "linkReference") uses.push(node);
    if ("children" in node) for (const child of node.children) visit(child);
    if (node.type !== "definition" || !node.position) return;
    for (let i = node.position.start.line; i <= node.position.end.line; i++) protectedRows.add(i - 1);
    const first = definitions.get(node.identifier);
    if (first) {
      // Deleting the first definition would activate the next one.
      first.keep = true;
      return;
    }
    const title = node.title?.replace(/\r?\n/g, " ").replace(/["\\]/g, "\\$&");
    const suffix = title === undefined ? "" : ' "' + title + '"';
    definitions.set(node.identifier, { definition: node, suffix, uses: 0, linked: 0, keep: !top });
  }
  for (const node of tree.children) visit(node, true);
  if (!definitions.size) return;
  const byRow = new Map<number, Map<number, Reference>>();
  for (const node of uses) {
    const target = definitions.get(node.identifier);
    if (!target) continue;
    target.uses++;
    const loc = node.position;
    if (!loc || loc.start.line !== loc.end.line) continue;
    const row = loc.start.line - 1;
    let columns = byRow.get(row);
    if (!columns) {
      columns = new Map();
      byRow.set(row, columns);
    }
    const label = node.type === "linkReference" ? labelOf(node, content) : undefined;
    columns.set(loc.start.column - 1, { target, next: loc.end.column - 1, label });
  }

  let size = 0;
  function replace(ref: Reference, resolve: (name: string, wiki: boolean) => string | undefined) {
    const { label, target } = ref;
    if (!label) return;
    const url = resolve(target.definition.url, false);
    if (!url) return;
    // A very long title shared by many short references can inflate a
    // small source before the normal final UTF-8 note-size check.
    size += label.length + url.length + target.suffix.length + 2;
    if (size > noteBytes) tooLarge();
    target.linked++;
    return label + "(" + url + target.suffix + ")";
  }

  function finish(lines: string[]) {
    for (const { uses, linked, definition, keep } of definitions.values()) {
      if (!linked || linked !== uses || keep || !definition.position) continue;
      for (let i = definition.position.start.line - 1; i < definition.position.end.line; i++)
        lines[i] = lines[i].endsWith("\r") ? "\r" : "";
    }
  }
  return { protectedRows, byRow, replace, finish };
}
