// A selection crossing the pane boundary must never be sent as text or as a whole-note fallback.
export function readNoteSelection(input?: HTMLTextAreaElement | null, preview?: HTMLElement | null) {
  if (!preview) return input?.value.slice(input.selectionStart, input.selectionEnd).trim() ?? "";
  const selection = window.getSelection();
  if (!selection?.rangeCount) return "";
  const startsHere = preview.contains(selection.anchorNode);
  const endsHere = preview.contains(selection.focusNode);
  if (startsHere !== endsHere || selection.rangeCount > 1) return null;
  return startsHere ? selection.toString().trim() : "";
}
