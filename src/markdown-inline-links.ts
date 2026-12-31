// Pair delimiters once per line. An unmatched opener must not hide a later
// complete link or cause repeated scans to the end of a long paragraph.
export function inlineLinks(line: string, offset: number, afterCode: (start: number, width: number) => number | undefined) {
  if (!line.includes("](", offset)) return;
  const marks: number[] = [];
  const brackets: number[] = [];
  const labels = new Map<number, [number, number]>();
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
      if (left !== undefined && line[token.index + 1] === "(") labels.set(marks[left], [left, index]);
    }
  }
  if (!labels.size) return;

  const stack: number[] = [];
  const ends = new Map<number, number>();
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === "(") stack.push(i);
    else if (line[i] === ")") {
      const open = stack.pop();
      if (open !== undefined && line[open - 1] === "]") ends.set(open, i);
    }
  }

  // Angle-delimited destinations may contain spaces and unmatched parentheses.
  const angle = /[ \t]*<([^<>\r\n]+)>[ \t]*\)/y;
  return (open: number) => {
    const bounds = labels.get(open);
    if (!bounds) return;
    const [left, right] = bounds;
    const address = marks[right] + 1;
    const start = address + 1;
    angle.lastIndex = start;
    const wrapped = angle.exec(line);
    const end = wrapped ? angle.lastIndex - 1 : ends.get(address);
    if (end === undefined) return;
    // Preserve the exact filename, including any leading space.
    const raw = wrapped ? wrapped[1] : line.slice(start, end);
    // A complete link owns its label even when no import target is usable.
    const target = /[<>\r\n]/.test(raw) ? undefined : raw.replace(/\\([()])/g, "$1");
    let label = "", pos = open;
    for (let i = left + 1; i < right; i++) {
      label += line.slice(pos, marks[i]) + "\\";
      pos = marks[i];
    }
    return { label: label + line.slice(pos, address), address, target, next: end + 1 };
  };
}
