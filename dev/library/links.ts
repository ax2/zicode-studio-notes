import { markdownProse } from "../../src/markdown-prose";
import { wikiLabel } from "../../src/wiki-markdown";
import { linkDestinations } from "./link-destinations";

// Only touch link destinations in ordinary Markdown, keeping escaped text,
// inline code, indented examples and fenced blocks verbatim.
export function mapLinks(content: string, resolve: (target: string, wiki: boolean) => string | undefined) {
  const lines = content.split("\n");
  const { kinds, codeEnd } = markdownProse(lines);
  let skip: ReturnType<typeof codeEnd>;
  return lines.map((line, row) => {
    if (kinds[row] !== "prose" || (skip && row < skip.row)) return line;
    const tokens = /\\.|\x60+|!?\[\[([^[\]\r\n]+)\]\]|!?(\[(?:\\.|[^\\[\]\r\n])*\])\(/g;
    if (skip?.row === row) tokens.lastIndex = skip.end;
    let destination: ReturnType<typeof linkDestinations> | undefined;
    let result = "", start = 0;
    for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
      const [match, wiki, label] = token;
      if (match[0] === "\x60") {
        skip = codeEnd(row, tokens.lastIndex, match.length);
        if (!skip) continue;
        if (skip.row > row) break;
        tokens.lastIndex = skip.end;
        continue;
      }
      if (match.startsWith("\\")) continue;
      let replacement: string;
      if (wiki) {
        if (match.startsWith("!")) continue;
        const [name, ...alias] = wiki.split("|");
        const url = resolve(name.trim(), true);
        if (!url) continue;
        const text = wikiLabel(alias.length ? alias.join("|") : name);
        replacement = "[" + text + "](" + url + ")";
      } else {
        destination ??= linkDestinations(line);
        const path = destination(tokens.lastIndex);
        if (!path) continue;
        tokens.lastIndex = path.next;
        if (match.startsWith("!")) continue;
        const url = resolve(path.target, false);
        if (!url) continue;
        replacement = label + "(" + url + ")";
      }
      result += line.slice(start, token.index) + replacement;
      start = tokens.lastIndex;
    }
    return result + line.slice(start);
  }).join("\n");
}
