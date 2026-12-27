import { createFenceTracker } from "../../src/markdown-fences";

interface Position { row: number; end: number }

// Scan ordinary lines in source order. An indented example is opaque but
// does not end a paragraph. Blank lines and fenced blocks do.
export function markdownProse(lines: string[]) {
  const fence = createFenceTracker();
  const kinds = lines.map(line => {
    if (fence(line) || !line.trim()) return "boundary";
    return /^( {4}|\t)/.test(line) ? "indented" : "prose";
  });
  const last = new Map<number, Position>();
  let boundary = 0;

  // Index once, lazily. Absent closers then cost a lookup, and successful
  // scans jump straight over code, including escapes and example links.
  function codeEnd(row: number, start: number, width: number) {
    if (row >= boundary) {
      last.clear();
      for (boundary = row; boundary < lines.length && kinds[boundary] !== "boundary"; boundary++) {
        if (kinds[boundary] !== "prose") continue;
        for (const run of lines[boundary].matchAll(/\x60+/g)) {
          last.set(run[0].length, { row: boundary, end: run.index + run[0].length });
        }
      }
    }
    const final = last.get(width);
    if (!final || final.row < row || (final.row === row && final.end <= start)) return;
    const runs = /\x60+/g;
    for (let i = row; i <= final.row; i++) {
      if (kinds[i] !== "prose") continue;
      runs.lastIndex = i === row ? start : 0;
      for (let run = runs.exec(lines[i]); run; run = runs.exec(lines[i])) {
        if (run[0].length === width) return { row: i, end: runs.lastIndex };
      }
    }
  }

  return { kinds, codeEnd };
}
