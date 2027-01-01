// Only markdownCode generates bare backtick lines. Its delimiter is longer
// than any run inside the example, so a shorter line cannot close it.
export function hasCodeBlock(text: string) {
  return /^\x60{3,}\n/m.test(text);
}

function formatLines(
  text: string,
  format: (line: string, index: number, lines: string[]) => string,
) {
  const lines = text.split("\n");
  let fence = "";
  for (const [index, line] of lines.entries()) {
    if (fence) {
      if (line === fence) fence = "";
    } else if (/^\x60{3,}$/.test(line)) {
      fence = line;
    } else if (line.trim()) {
      lines[index] = format(line, index, lines);
    }
  }
  return lines.join("\n");
}

// Keep word separators outside the delimiters. Use the first visible
// label for a link instead of repeating a potentially long destination.
export function wrapInline(text: string, open: string, close = open) {
  let linked = false;
  function wrap(line: string) {
    const label = line.trim();
    if (!label || linked) return line;
    linked = open === "[";
    return line.replace(label, value => open + value + close);
  }
  return hasCodeBlock(text) ? formatLines(text, wrap) : wrap(text);
}

export function heading(text: string, level: number) {
  let prefix = "#".repeat(level) + " ";
  return formatLines(text, line => {
    const title = prefix + line;
    prefix = "";
    return title;
  });
}

// Keep generated block syntax at the top level so code stays copyable
// and tables remain navigable between quoted paragraphs.
export function quoteParagraphs(text: string) {
  let previous = -1;
  return formatLines(text, (line, index, lines) => {
    if (/^(?:\||#{1,6} |[-+] |\d+\. )/.test(line)) return line;
    if (previous >= 0 && previous === index - 2 && !lines[index - 1]) lines[index - 1] = ">";
    previous = index;
    return "> " + line;
  });
}
