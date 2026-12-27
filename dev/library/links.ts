import { createFenceTracker } from "../../src/markdown-fences";
import { linkDestinations } from "./link-destinations";

// Only touch link destinations in ordinary Markdown, keeping escaped text,
// inline code, indented examples and fenced blocks verbatim.
export function mapLinks(content: string, resolve: (target: string, wiki: boolean) => string | undefined) {
  const fence = createFenceTracker();
  let ticks = 0;
  return content.split("\n").map(line => {
    const block = fence(line);
    if (block || !line.trim()) ticks = 0;
    if (block || /^( {4}|\t)/.test(line)) return line;
    const tokens = /\\.|\x60+|!?\[\[([^[\]\r\n]+)\]\]|!?(\[(?:\\.|[^\\[\]\r\n])*\])\(/g;
    let destination: ReturnType<typeof linkDestinations> | undefined;
    let result = "", start = 0;
    for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
      const [match, wiki, label] = token;
      if (match[0] === "\x60") {
        if (!ticks) ticks = match.length;
        else if (ticks === match.length) ticks = 0;
        continue;
      }
      if (ticks || match.startsWith("\\")) continue;
      let replacement: string;
      if (wiki) {
        if (match.startsWith("!")) continue;
        const [name, ...alias] = wiki.split("|");
        const url = resolve(name.trim(), true);
        if (!url) continue;
        const text = (alias.length ? alias.join("|") : name).trim().replace(/[\\[\]]/g, "\\$&");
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
