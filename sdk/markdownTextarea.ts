import type { MarkdownEdit } from "./markdownFormatting";

export function insertMarkdownBlock(
  value: string,
  start: number,
  end: number,
  block: MarkdownEdit,
): MarkdownEdit {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const leading = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trailing = !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const offset = before.length + leading.length;
  return {
    next: before + leading + block.next + trailing + after,
    cursor: offset + block.cursor,
    selection: block.selection && {
      start: offset + block.selection.start,
      end: offset + block.selection.end,
    },
  };
}

export function applyMarkdownTextareaEdit(
  textarea: HTMLTextAreaElement,
  edit: MarkdownEdit,
  update: (value: string) => void,
) {
  const { value, scrollTop, scrollLeft } = textarea;
  if (value !== edit.next) {
    // WebView2's insertText command retains the textarea's native undo/redo stack.
    let start = 0;
    let before = value.length;
    let after = edit.next.length;
    while (start < before && start < after && value[start] === edit.next[start]) start++;
    while (before > start && after > start && value[before - 1] === edit.next[after - 1]) {
      before--;
      after--;
    }
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(start, before);
    textarea.ownerDocument.execCommand?.("insertText", false, edit.next.slice(start, after));
    update(edit.next);
  }
  const selection = edit.selection ?? { start: edit.cursor, end: edit.cursor };
  requestAnimationFrame(() => {
    if (
      !textarea.isConnected ||
      textarea.value !== edit.next ||
      textarea.ownerDocument.activeElement !== textarea
    )
      return;
    textarea.setSelectionRange(selection.start, selection.end);
    textarea.scrollTop = scrollTop;
    textarea.scrollLeft = scrollLeft;
  });
}
