// Pair delimiters once per line. An unmatched opener must not hide a later
// complete link or cause repeated scans to the end of a long paragraph.
export function inlineLinks(line: string, offset: number, afterCode: (start: number, width: number) => number | undefined) {
  if (!line.includes("](", offset)) return;
  const marks: number[] = [];
  const brackets: number[] = [];
  const labels = new Map<number, [number, number]>();
  const ends = new Map<number, { split: number; end: number; title?: string } | undefined>();
  const tokens = /\\.|\x60+|[\[\]]/g;
  tokens.lastIndex = offset;
  for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
    const [match] = token;
    if (match[0] === "\\") continue;
    if (match[0] === "\x60") {
      tokens.lastIndex = afterCode(tokens.lastIndex, match.length) ?? tokens.lastIndex;
      continue;
    }
    // Retain only structural brackets so escaping a label never changes code.
    const index = marks.push(token.index) - 1;
    if (match === "[") brackets.push(index);
    else {
      const left = brackets.pop();
      if (left !== undefined && line[token.index + 1] === "(") {
        labels.set(marks[left], [left, index]);
        ends.set(token.index + 1, undefined);
      }
    }
  }
  if (!labels.size) return;

  const stack: number[] = [];
  // Angle destinations and quoted titles may contain unmatched parentheses.
  // Only try a title once per whitespace run, directly inside the address.
  const parts = /\\.|\([ \t]*<[^<>\r\n]+>|[()]|[ \t]+/g;
  const title = /("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\((?:\\.|[^()\\\r\n])*\))[ \t]*\)/y;
  for (let part = parts.exec(line); part; part = parts.exec(line)) {
    const i = part.index;
    if (line[i] === "\\") continue;
    if (line[i] === "(") {
      stack.push(i);
      // A stray opener cannot protect text as an angle destination or title.
      if (!ends.has(i)) parts.lastIndex = i + 1;
    } else if (line[i] === ")") {
      const open = stack.pop();
      if (open !== undefined && ends.has(open)) ends.set(open, { split: i, end: i });
    } else {
      const open = stack.at(-1);
      if (open === undefined || !ends.has(open)) continue;
      title.lastIndex = parts.lastIndex;
      const found = title.exec(line);
      if (!found) continue;
      ends.set(open, { split: i, end: title.lastIndex - 1, title: found[1].slice(1, -1) });
      stack.pop();
      parts.lastIndex = title.lastIndex;
    }
  }

  return (open: number) => {
    const bounds = labels.get(open);
    if (!bounds) return;
    const [left, right] = bounds;
    const address = marks[right] + 1;
    const pair = ends.get(address);
    if (!pair) return;
    const { split, end, title } = pair;
    // Preserve the exact filename, including any leading space.
    const path = line.slice(address + 1, split);
    const target = /^[ \t]*<([^<>\r\n]+)>[ \t]*$/.exec(path)?.[1] ?? path;
    let label = "", pos = open;
    for (let i = left + 1; i < right; i++) {
      label += line.slice(pos, marks[i]) + "\\";
      pos = marks[i];
    }
    return { label: label + line.slice(pos, address), address, target, title, split, next: end + 1 };
  };
}
