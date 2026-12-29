type ReadNode = (child: Node, verbatim: boolean) => string;

function tag(node: Node) {
  return node.nodeType === 1 ? (node as Element).localName.toLowerCase() : "";
}

// Highlighters use both explicit line breaks and one block per line.
// A <div><br/></div> represents a blank line, whereas a source LF between
// two divs already separates them. Omitted subtrees never add separators.
export function codeParts(node: Node, read: ReadNode) {
  const parts: string[] = [];
  let afterLine = false;
  for (const child of node.childNodes) {
    const text = read(child, true);
    if (!text) continue;
    const name = tag(child);
    const line = name === "div" || name === "p";
    if ((line || (afterLine && !text.startsWith("\n"))) && parts.length && !parts.at(-1)!.endsWith("\n"))
      parts.push("\n");
    parts.push(text);
    afterLine = line;
  }
  return parts;
}

// A closing backtick directly followed by another opening backtick looks
// like a literal run inside the span. Group adjacent tokens before wrapping.
export function proseParts(node: Node, read: ReadNode, wrap: (text: string) => string) {
  const parts: string[] = [];
  const tokens: string[] = [];
  function flush() {
    if (tokens.length) parts.push(wrap(tokens.join("")));
    tokens.length = 0;
  }
  for (const child of node.childNodes) {
    const inline = tag(child) === "code";
    const text = read(child, inline);
    if (!text) continue;
    if (inline) tokens.push(text);
    else {
      flush();
      parts.push(text);
    }
  }
  flush();
  return parts;
}

export function markdownCode(text: string, block: boolean) {
  if (!text) return "";
  const padded = !block && (text.startsWith("\x60") || text.endsWith("\x60") ||
    (text.startsWith(" ") && text.endsWith(" ") && /[^ ]/.test(text)));
  let width = block ? 3 : padded ? 2 : 1;
  for (const run of text.matchAll(/\x60+/g)) width = Math.max(width, run[0].length + 1);
  const marker = "\x60".repeat(width);
  // The renderer removes the LF before the closing fence or a pair of
  // padding spaces in an inline span. Keep both separate from the source.
  if (block) return "\n\n" + marker + "\n" + text + "\n" + marker + "\n\n";
  const pad = padded ? " " : "";
  return marker + pad + text + pad + marker;
}
