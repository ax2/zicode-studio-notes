// A quote continues with another >. A list item continues at the column
// following its marker. Track each prefix in order, including mixed nesting.
const quote = /^ {0,3}>[ \t]?/;
const list = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]{1,4}/;
type Prefix = ">" | number;

function continuation(line: string, path: Prefix[]) {
  for (const part of path) {
    if (part === ">") {
      const marker = quote.exec(line);
      if (!marker) return null;
      line = line.slice(marker[0].length);
    } else {
      let pos = 0;
      for (let column = 0; column < part; pos++) {
        if (line[pos] === " ") column++;
        else if (line[pos] === "\t") column += 4 - column % 4;
        else return pos === line.length ? "" : null;
      }
      line = line.slice(pos);
    }
  }
  return line;
}

function opening(line: string) {
  if (!/(?:`{3}|~{3})/.test(line)) return;
  const path: Prefix[] = [];
  for (;;) {
    const marker = quote.exec(line) ?? list.exec(line);
    if (!marker) break;
    const prefix = marker[0];
    path.push(prefix.includes(">") ? ">" : prefix.length);
    line = line.slice(prefix.length);
  }
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match || (match[1][0] === "`" && match[2].includes("`"))) return;
  return { path, marker: match[1], quoted: path.includes(">") };
}

// Call once per line. Keep the original CRLF bytes in the caller's text.
export function createFenceTracker({ markDelimiters = false } = {}) {
  let block: ReturnType<typeof opening>;
  return (raw: string) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (block) {
      const body = continuation(line, block.path);
      if (body !== null) {
        const { marker, quoted } = block;
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(body);
        if (close?.[1].startsWith(marker)) {
          block = undefined;
          if (markDelimiters) return "delimiter";
        }
        return quoted ? "quote" : "code";
      }
      // The containing quote or item ended without an explicit closer.
      // This line can begin another block or contain a live reference.
    }
    block = opening(line);
    if (block && markDelimiters) return "delimiter";
    if (block) return block.quoted ? "quote" : "code";
  };
}
