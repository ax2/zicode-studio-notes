import type { MarkdownEdit } from "@zicode/studio-sdk";

export function colorMarkdownSelection(value: string, start: number, end: number, color: string): MarkdownEdit {
  const selected = value.slice(start, end);
  const open = `<span style="color:${color}">`;
  const close = "</span>";
  const replacement = selected
    ? selected.split("\n").map((line) => line.trim() ? open + line + close : line).join("\n")
    : open + close;
  return {
    next: value.slice(0, start) + replacement + value.slice(end),
    cursor: selected ? start + replacement.length : start + open.length,
    selection: selected && !selected.includes("\n")
      ? { start: start + open.length, end: start + open.length + selected.length }
      : undefined,
  };
}

export function noteTextColors(source: string) {
  let prefix = "\uE020";
  while (source.includes(prefix)) prefix += "\uE020";
  const values: string[] = [];
  const token = new RegExp(`${prefix}(\\d+)\uE021`, "g");
  function protect(text: string) {
    const open: number[] = [];
    const pairs = new Set<number>();
    const pattern = /\\.|\x60+[^\x60]*\x60+|<span style="color:(#[0-9a-f]{6})">|<\/span>/gi;
    const matches = [...text.matchAll(pattern)];
    for (const [index, match] of matches.entries()) {
      if (match[1]) open.push(index);
      else if (match[0].toLowerCase() === "</span>" && open.length) {
        const start = open.pop();
        if (start !== undefined) pairs.add(start);
        pairs.add(index);
      }
    }
    if (!pairs.size) return text;
    let result = "";
    let end = 0;
    for (const [index, match] of matches.entries()) {
      if (!pairs.has(index)) continue;
      const colorIndex = values.push(match[1] ?? "") - 1;
      result += text.slice(end, match.index) + `${prefix}${colorIndex}\uE021`;
      end = match.index + match[0].length;
    }
    return result + text.slice(end);
  }
  function restore(container: HTMLElement) {
    if (!values.length) return;
    const document = container.ownerDocument;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const colors: string[] = [];
    let previousBlock: Element | null = null;
    for (const node of nodes) {
      const block = node.parentElement?.closest("p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6") ?? null;
      if (block !== previousBlock) colors.length = 0;
      previousBlock = block;
      if (node.parentElement?.closest("pre")) continue;
      const matches = [...node.data.matchAll(token)];
      if (!matches.length && !colors.length) continue;
      const replacement = document.createDocumentFragment();
      const append = (text: string) => {
        if (!text) return;
        const color = colors.at(-1);
        if (!color) {
          replacement.append(text);
          return;
        }
        const span = document.createElement("span");
        span.style.color = color;
        span.textContent = text;
        replacement.append(span);
      };
      let end = 0;
      for (const match of matches) {
        append(node.data.slice(end, match.index));
        const color = values[Number(match[1])];
        if (color) colors.push(color);
        else colors.pop();
        end = match.index + match[0].length;
      }
      append(node.data.slice(end));
      node.replaceWith(replacement);
    }
  }
  return { protect, restore };
}
