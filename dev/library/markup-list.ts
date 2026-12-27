import { listStart, orderedList as counterFor } from "../../src/markup-list";

export function hidden(element: Element) {
  return element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true";
}

export const orderedList = (list: Element) => counterFor(list, hidden);

export function listItem(item: Element, text: string, counter?: ReturnType<typeof orderedList>) {
  const todo = /^- \[([ x])\]\s*/.exec(text);
  const check = todo ? undefined : listStart(item, hidden)?.checkbox;
  const mark = todo?.[1] ?? (check && (check.hasAttribute("checked") ? "x" : " "));
  const number = counter?.(item, mark !== undefined || text.includes("\n") || !text);
  if (!text) return "";
  if (mark !== undefined)
    return "\n- [" + mark + "] " + (number ?? "") + text.slice(todo?.[0].length ?? 0);
  return "\n" + (number ?? "- ") + text;
}
