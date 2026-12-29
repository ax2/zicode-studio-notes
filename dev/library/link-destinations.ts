// Pair parentheses once per line. A broken link may precede another link,
// so searching to the end for every unmatched opener can rescan a long line.
export function linkDestinations(line: string) {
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
  return (start: number) => {
    angle.lastIndex = start;
    const wrapped = angle.exec(line);
    const end = wrapped ? angle.lastIndex - 1 : ends.get(start - 1);
    if (end === undefined) return;
    // Preserve the exact filename, including any leading space.
    const raw = wrapped ? wrapped[1] : line.slice(start, end);
    if (!raw || /[<>\r\n]/.test(raw)) return;
    return { target: raw.replace(/\\([()])/g, "$1"), next: end + 1 };
  };
}
