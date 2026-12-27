// Some highlighters wrap lines in divs instead of using line feeds or br.
// Keep explicit breaks and use the same filtered traversal for nested spans.
export function codeLines(node: Node, read: (child: Node) => string) {
  const parts: string[] = [];
  let afterBlock = false;
  for (const child of node.childNodes) {
    const text = read(child);
    if (!text) continue;
    const block = child.nodeName === "DIV" || child.nodeName === "P";
    if ((block || afterBlock) && parts.length && !parts.at(-1)!.endsWith("\n")) parts.push("\n");
    parts.push(text);
    afterBlock = block;
  }
  return parts.join("");
}

export function pastedCode(text: string, block: boolean) {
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
