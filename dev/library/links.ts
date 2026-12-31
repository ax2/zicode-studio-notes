import { markdownProse } from "../../src/markdown-prose";
import { wikiLabel } from "../../src/wiki-markdown";
import { referenceLinks } from "./reference-links";

type Resolver = (target: string, wiki: boolean) => string | undefined;

export function mapLinks(content: string, resolve: Resolver) {
  return rewriteLinks(content, resolve);
}

// The summary parser needs only the label. Drop destinations and titles
// before clipping large inputs, without expanding references or wiki links.
export function compactInlineLinks(content: string) {
  return rewriteLinks(content, null);
}

// Only touch link destinations in ordinary Markdown, keeping escaped text,
// inline code, indented examples and fenced blocks verbatim.
function rewriteLinks(content: string, resolve: Resolver | null) {
  const lines = content.split("\n");
  const refs = resolve ? referenceLinks(content) : undefined;
  const { kinds, codeEnd, links } = markdownProse(lines);
  let skip: ReturnType<typeof codeEnd>;
  const resultLines = lines.map((line, row) => {
    if (refs?.protectedRows.has(row) || kinds[row] !== "prose" || (skip && row < skip.row)) return line;
    const tokens = /\\.|\x60+|!?\[\[([^[\]\r\n]+)\]\]|!?\[/g;
    if (skip?.row === row) tokens.lastIndex = skip.end;
    const references = refs?.byRow.get(row);
    const explicit = links(row, tokens.lastIndex);
    let result = "", start = 0;
    for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
      const [match, wiki] = token;
      if (match[0] === "\x60") {
        skip = codeEnd(row, tokens.lastIndex, match.length);
        if (!skip) continue;
        if (skip.row > row) break;
        tokens.lastIndex = skip.end;
        continue;
      }
      if (match.startsWith("\\")) continue;
      const image = match.startsWith("!");
      const link = explicit?.(token.index + (image ? 1 : 0));
      const ref = references?.get(token.index);
      let replacement: string;
      if (!resolve) {
        if (!link) continue;
        tokens.lastIndex = link.next;
        replacement = line.slice(token.index, link.address) + "()";
      } else if (refs && ref && !link) {
        tokens.lastIndex = ref.next;
        // Plain CommonMark treats a GFM checkbox as a shortcut link.
        if (/^\[[xX]\]$/.test(ref.label ?? "") && /(?:^|[ \t>])(?:[-*+]|\d{1,9}[.)])[ \t]+$/.test(line.slice(0, token.index))) continue;
        const text = refs.replace(ref, resolve);
        if (!text) continue;
        replacement = text;
      } else if (link) {
        tokens.lastIndex = link.next;
        if (image || !link.target || /[<>\r\n]/.test(link.target)) continue;
        const url = resolve(link.target.replace(/\\([()])/g, "$1"), false);
        if (!url) continue;
        replacement = link.label + "(" + url + line.slice(link.split, link.next);
      } else if (wiki && !image) {
        const [name, ...alias] = wiki.split("|");
        const url = resolve(name.trim(), true);
        if (!url) continue;
        const text = wikiLabel(alias.length ? alias.join("|") : name);
        replacement = "[" + text + "](" + url + ")";
      } else continue;
      result += line.slice(start, token.index) + replacement;
      start = tokens.lastIndex;
    }
    return result + line.slice(start);
  });
  refs?.finish(resultLines);
  return resultLines.join("\n");
}
