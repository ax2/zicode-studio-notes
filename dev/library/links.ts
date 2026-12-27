import { createFenceTracker } from "../../src/markdown-fences";

// Only touch link destinations in ordinary Markdown, keeping escaped text,
// inline code, indented examples and fenced blocks verbatim.
export function mapLinks(content: string, resolve: (target: string, wiki: boolean) => string | undefined) {
  const fence = createFenceTracker();
  let ticks = 0;
  return content.split("\n").map(line => {
    const block = fence(line);
    if (block || !line.trim()) ticks = 0;
    if (block || /^( {4}|\t)/.test(line)) return line;
    return line.replace(/\\.|\x60+|!?\[\[([^[\]\r\n]+)\]\]|!?(\[(?:\\.|[^\\[\]\r\n])*\])\(([^()\r\n]+)\)/g,
      (match, wiki: string | undefined, label: string | undefined, target: string | undefined) => {
        if (match[0] === "\x60") {
          if (!ticks) ticks = match.length;
          else if (ticks === match.length) ticks = 0;
        }
        if (ticks || match.startsWith("\\") || match.startsWith("!")) return match;
        if (wiki) {
          const [name, ...alias] = wiki.split("|");
          const url = resolve(name.trim(), true);
          if (!url) return match;
          const label = (alias.length ? alias.join("|") : name).trim().replace(/[\\[\]]/g, "\\$&");
          return "[" + label + "](" + url + ")";
        }
        const url = target && resolve(target, false);
        return url ? label + "(" + url + ")" : match;
      });
  }).join("\n");
}
