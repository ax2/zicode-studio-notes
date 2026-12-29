import { replaceSelection } from "@zicode/studio-sdk";

type EditorRange = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd">;

function lineStart(value: string, cursor: number) {
  return cursor === 0 ? 0 : value.lastIndexOf("\n", cursor - 1) + 1;
}

export function continueNoteList({ value, selectionStart: start, selectionEnd: end }: EditorRange) {
  if (start !== end) return;
  const from = lineStart(value, start);
  const match = value.slice(from, start).match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  if (!match) return;
  const [, indent, marker, content] = match;
  if (!content) return replaceSelection(value, from, start, "");
  const next = marker.replace(/^\d+/, (digits) => String(Number(digits) + 1));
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
