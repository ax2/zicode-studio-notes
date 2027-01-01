import { markdownProse } from "./markdown-prose";
import { wikiTokens } from "./wiki-markdown";

export function noteLinkInput(value: string, cursor: number) {
  const from = value.lastIndexOf("\n", cursor - 1) + 1;
  const prefix = value.slice(from, cursor);
  const column = prefix.lastIndexOf("[[");
  if (column < 0 || prefix.includes("]", column)) return;

  // Ordinary input stops above. A candidate needs both sides of the caret:
  // a closing backtick may follow it, even on a later line.
  const lines = value.includes("\x60") || value.includes("~~~") ? value.split("\n") : [prefix];
  const row = lines.length > 1 ? value.slice(0, from).split("\n").length - 1 : 0;
  const { kinds, codeEnd } = markdownProse(lines, true);
  if (kinds[row] !== "prose") return;
  let first = row;
  while (first && (kinds[first - 1] === "prose" || kinds[first - 1] === "opaque")) first--;
  for (let i = first; i <= row; i++) {
    if (kinds[i] !== "prose") continue;
    const tokens = wikiTokens();
    for (let token = tokens.exec(lines[i]); token; token = tokens.exec(lines[i])) {
      if (i === row && token.index >= column) {
        if (token.index === column) return { start: from + column, query: prefix.slice(column + 2) };
        return;
      }
      if (token[0][0] !== "\x60") continue;
      const end = codeEnd(i, tokens.lastIndex, token[0].length);
      if (!end) continue;
      if (end.row > row) return;
      i = end.row;
      tokens.lastIndex = end.end;
    }
  }
}
