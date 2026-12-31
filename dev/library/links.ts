import { markdownProse } from "../../src/markdown-prose";
import { wikiLabel } from "../../src/wiki-markdown";

// Only touch link destinations in ordinary Markdown, keeping escaped text,
// inline code, indented examples and fenced blocks verbatim.
export function mapLinks(content: string, resolve: (target: string, wiki: boolean) => string | undefined) {
  const lines = content.split("\n");
  const { kinds, codeEnd, links } = markdownProse(lines);
  let skip: ReturnType<typeof codeEnd>;
  return lines.map((line, row) => {
    if (kinds[row] !== "prose" || (skip && row < skip.row)) return line;
    const tokens = /\\.|\x60+|!?\[\[([^[\]\r\n]+)\]\]|!?\[/g;
    if (skip?.row === row) tokens.lastIndex = skip.end;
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
      let replacement: string;
      if (link) {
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
  }).join("\n");
}
