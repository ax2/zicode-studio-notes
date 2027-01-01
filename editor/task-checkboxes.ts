import { commandsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import type { EditorView } from "@milkdown/kit/prose/view";

const checkbox = "input.milkdown-task-checkbox";

export function setupTaskCheckboxes(view: EditorView, ctx: Ctx) {
  const root = view.dom;
  let fallback = "Untitled task";

  // The GFM widget names tasks from ProseMirror text. An inline atom (a
  // wiki link or an image placeholder) only has text in its rendered view.
  function refresh(label = fallback) {
    fallback = label;
    for (const input of root.querySelectorAll<HTMLInputElement>(checkbox)) {
      const text = input.nextElementSibling?.textContent?.trim() || fallback;
      if (input.getAttribute("aria-label") !== text) input.setAttribute("aria-label", text);
    }
  }

  // The widget stops editor keymaps, so route only history shortcuts
  // back to this editor. Space and Tab remain native.
  function history(event: KeyboardEvent) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches(checkbox) || !view.editable ||
        event.defaultPrevented || view.composing || event.isComposing ||
        event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && (key !== "y" || event.shiftKey)) return;
    event.preventDefault();
    event.stopPropagation();
    const command = key === "y" || event.shiftKey ? redoCommand : undoCommand;
    ctx.get(commandsCtx).call(command.key);
    if (input.isConnected) input.focus({ preventScroll: true });
  }

  root.addEventListener("keydown", history);
  refresh();
  return {
    refresh,
    destroy() { root.removeEventListener("keydown", history); },
  };
}
