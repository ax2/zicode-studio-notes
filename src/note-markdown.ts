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

// Route both preview and attachment recovery through the same interpretation.
// Restore only literal backticks and escaped marker characters, never raw HTML.
export function renderNoteMarkdown(source: string, prepare?: (line: string) => string) {
  // The SDK reads task markers after a bullet. Keep the original step as
  // visible text while previewing a numbered task. Never change a sample.
  const task = /^( {0,3})(\d{1,9}[.)])[ \t]+(\[[ xX]\])(?=[ \t]+\S)/m;
  if (task.test(source)) {
    const fence = createFenceTracker();
    source = source.split("\n").map(line => fence(line) ? line : line.replace(task, "$1- $3 $2")).join("\n");
  }
  if (!source.includes("\x60\x60")) return renderMarkdown(source, prepare);
  const html = renderMarkdown(source.replaceAll(codeEscape, codeEscape + codeEscape), line => {
    const normalized = inlineCode(line);
    return prepare ? prepare(normalized) : normalized;
  });
  return html.replace(/\uE022([\uE022\uE023])/g, (_, char) => char === codeEscape ? codeEscape : "\x60");
}
