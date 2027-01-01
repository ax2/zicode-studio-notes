import { renderMarkdown } from "@zicode/studio-sdk";
import { createFenceTracker } from "./markdown-fences";

const codeEscape = "\uE022";
const literalTick = codeEscape + "\uE023";

// The SDK accepts single-backtick spans. Adapt matching runs inside the SDK's
// inline callback, after block parsing and before links, colors or images.
function inlineCode(line: string) {
  if (!line.includes("\x60\x60")) return line;
  // Index possible closers once instead of rescanning a long line for every opener.
  const closers = new Map<number, number[]>();
  for (const run of line.matchAll(/\x60+/g)) {
    const width = run[0].length;
    const positions = closers.get(width);
    if (positions) positions.push(run.index);
    else closers.set(width, [run.index]);
  }
  for (const positions of closers.values()) positions.reverse();

  let result = "", start = 0;
  for (const run of line.matchAll(/\\.|\x60+/g)) {
    if (run.index < start || run[0][0] === "\\") continue;
    const width = run[0].length;
    const positions = closers.get(width);
    while (positions?.length && positions[positions.length - 1] <= run.index) positions.pop();
    const end = positions?.pop();
    result += line.slice(start, run.index);
    if (end === undefined) {
      result += literalTick.repeat(width);
      start = run.index + width;
      continue;
    }
    let body = line.slice(run.index + width, end);
    if (width > 1 && body.startsWith(" ") && body.endsWith(" ") && /[^ ]/.test(body))
      body = body.slice(1, -1);
    result += "\x60" + body.replaceAll("\x60", literalTick) + "\x60";
    start = end + width;
  }
  return result + line.slice(start);
}

// The SDK starts each ol at one. Carry the original number through the
// inline renderer and restore it as a numeric li value, never as raw markup.
const step = /^([ \t]*)(\d{1,9})([.)])[ \t]+(?:(\[[ xX]\])[ \t]+)?(?=\S)/m;

function numbered(source: string) {
  const fence = createFenceTracker();
  const lines = source.split("\n");
  type Group = { indent: number; delimiter: string; items: { row: number; match: RegExpExecArray }[] };
  const groups: Group[] = [], active: Group[] = [];
  let table = false;
  for (const [row, line] of lines.entries()) {
    // The SDK extracts fenced blocks before lists. It also allows
    // unindented examples after a marker on the opening fence.
    if (fence(line.replace(/^[ \t]*(?:(?:[-+*]|\d+\.)[ \t]+)?(?=~{3}|\x60{3})/, ""))) {
      table = false;
      if (/^\S/.test(line)) active.length = 0;
      continue;
    }
    // Tables without outside pipes can start with a number in a cell.
    const next = lines[row + 1];
    table = /(^|[^\\])\|/.test(line) && (table || /^[\s:|-]*\|[\s:|-]*$/.test(next) && next.includes("---"));
    if (!line.trim()) continue;
    const match = table ? null : step.exec(line);
    const indent = line.length - line.trimStart().length;
    while (active.length && active[active.length - 1].indent > indent) active.pop();
    if (!match || (indent > 3 && !lines[row - 1]?.trim())) {
      if (active.at(-1)?.indent === indent) active.pop();
      continue;
    }
    let group = active.at(-1);
    if (group?.indent !== indent || group.delimiter !== match[3]) {
      if (group?.indent === indent) active.pop();
      group = { indent, delimiter: match[3], items: [] };
      groups.push(group);
      active.push(group);
    }
    group.items.push({ row, match });
  }
  for (const { items } of groups) {
    const auto = items.every(({ match }) => match[2] === "1");
    items.forEach(({ row, match }, i) => {
      const [prefix, space, raw, delimiter, task] = match;
      const number = auto ? String(i + 1) : raw;
      const mark = task ? "- " + task + " " + number + delimiter + " " : "1. " + codeEscape + number + codeEscape;
      lines[row] = space + mark + lines[row].slice(prefix.length);
    });
  }
  return lines.join("\n");
}

// Route both preview and attachment recovery through the same interpretation.
export function renderNoteMarkdown(source: string, prepare?: (line: string) => string): string {
  const ordered = step.test(source);
  if (!ordered && !source.includes("\x60\x60")) return renderMarkdown(source, prepare);
  const escaped = source.replaceAll(codeEscape, codeEscape + codeEscape);
  const html = renderMarkdown(ordered ? numbered(escaped) : escaped, (line: string) => {
    const normalized = inlineCode(line);
    return prepare ? prepare(normalized) : normalized;
  });
  return html.replace(/<li>\uE022(\d{1,9})\uE022/g, (_: string, n: string) =>
    '<li value="' + n + (n.length > 3 ? '" class="notes-wide-step' : "") + '">')
    .replace(/\uE022([\uE022\uE023])/g, (_: string, char: string) => char === codeEscape ? codeEscape : "\x60");
}
