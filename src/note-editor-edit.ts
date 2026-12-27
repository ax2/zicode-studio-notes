import type { MarkdownEdit } from "@zicode/studio-sdk";

// Trim unchanged text without splitting surrogate pairs at either edge.
function changedRange(value: string, { next, cursor }: MarkdownEdit, caret: number) {
  let start = 0;
  const limit = Math.min(value.length, next.length);
  // Repeated markers belong to the line at the caret, including on undo.
  while (start < caret && start < limit && value[start] === next[start]) start++;
  if (start && (value.codePointAt(start - 1) ?? 0) > 0xffff) start--;
  // Native redo leaves the caret at the end of the replaced range. Include
  // the full link through its closing brackets even for an unchanged alias.
  const maxTail = Math.min(limit - start, next.length - cursor);
  let tail = 0;
  while (tail < maxTail && value.at(-tail - 1) === next.at(-tail - 1)) tail++;
  if (tail && (value.codePointAt(value.length - tail - 1) ?? 0) > 0xffff) tail--;
  return { start, end: value.length - tail, replacement: next.slice(start, next.length - tail) };
}

// The shared SDK 1.0.1 textarea command restores the selection on the next
// frame. In Notes the next keystroke can arrive first, so finish it here.
export function applyNoteEdit(
  textarea: HTMLTextAreaElement,
  edit: MarkdownEdit,
  update: (value: string) => void,
) {
  const { ownerDocument, value, scrollTop, scrollLeft } = textarea;
  textarea.focus({ preventScroll: true });
  if (ownerDocument.activeElement !== textarea || textarea.value !== value) return;
  if (value !== edit.next) {
    const { start, end, replacement } = changedRange(value, edit, textarea.selectionStart);
    textarea.setSelectionRange(start, end);
    // WebView2 keeps keyboard undo/redo when the native command is available.
    // A redone insertText("") can swallow the next replacement in Chromium.
    if (replacement) ownerDocument.execCommand?.("insertText", false, replacement);
    else ownerDocument.execCommand?.("delete", false);
    if (textarea.value === value) textarea.setRangeText(replacement, start, end);
    update(edit.next);
  }
  if (ownerDocument.activeElement !== textarea || textarea.value !== edit.next) return;
  const { start, end } = edit.selection ?? { start: edit.cursor, end: edit.cursor };
  textarea.setSelectionRange(start, end);
  textarea.scrollTop = scrollTop;
  textarea.scrollLeft = scrollLeft;
}
