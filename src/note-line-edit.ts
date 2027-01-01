import { replaceSelection } from "@zicode/studio-sdk";
import { createFenceTracker } from "./markdown-fences";

type EditorRange = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd">;

const item = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;

function columns(line: string, width = 0) {
  for (const ch of line) {
    if (ch === " ") width++;
    else if (ch === "\t") width += 4 - width % 4;
    else break;
  }
  return width;
}

// Four columns start literal code relative to the parent item's content,
// not necessarily to the left margin. Keep ordinary nested lists editable.
function inListContext(value: string, cursor: number) {
  let fence = createFenceTracker();
  const parents = [0];
  let prose = false;
  for (const line of value.slice(0, cursor).split("\n")) {
    if (!line.trim()) {
      fence(line);
      continue;
    }
    const indent = columns(line);
    while (indent < parents[parents.length - 1]) {
      parents.pop();
      fence = createFenceTracker();
    }
    // A fence on a continuation line belongs to its enclosing list item.
    const relative = indent - parents[parents.length - 1];
    const body = relative === indent ? line : " ".repeat(relative) + line.replace(/^[ \t]+/, "");
    prose = !fence(body) && relative < 4;
    const match = prose && item.exec(line);
    if (match) {
      const markerEnd = indent + match[2].length;
      const content = columns(match[3], markerEnd);
      parents.push(match[4] && content - markerEnd <= 4 ? content : markerEnd + 1);
    }
  }
  return prose;
}

function lineStart(value: string, cursor: number) {
  return cursor === 0 ? 0 : value.lastIndexOf("\n", cursor - 1) + 1;
}

export function continueNoteList({ value, selectionStart: start, selectionEnd: end }: EditorRange) {
  if (start !== end) return;
  const from = lineStart(value, start);
  const match = item.exec(value.slice(from, start));
  if (!match) return;
  const [, indent, marker, , content] = match;
  if ((columns(indent) >= 4 || value.includes("\x60\x60\x60") || value.includes("~~~")) &&
      !inListContext(value, start)) return;
  if (!content) return replaceSelection(value, from, start, "");
  const next = marker.replace(/^\d+/, (digits) => String(Number(digits) + 1));
  if (next.length > 10) return; // At most nine digits and a delimiter.
  return replaceSelection(value, start, end, "\n" + indent + next + " ");
}

export function indentNoteLines(
  { value, selectionStart: start, selectionEnd: end }: EditorRange,
  outdent: boolean,
) {
  if (start === end && !outdent) return replaceSelection(value, start, end, "  ");
  const from = lineStart(value, start);
  const lineEnd = value.indexOf("\n", end);
  const to = lineEnd === -1 ? value.length : lineEnd;
  const block = value.slice(from, to);
  const next = outdent ? block.replace(/^ {1,2}/gm, "") : block.replace(/^/gm, "  ");
  if (block === next) return;
  const removed = block.match(/^ {1,2}/)?.[0].length ?? 0;
  const cursor = outdent ? Math.max(from, start - removed) : start + 2;
  return { ...replaceSelection(value, from, to, next), cursor };
}
