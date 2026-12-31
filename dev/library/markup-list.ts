import { listStart, orderedList as counterFor } from "../../src/markup-list";

export function hidden(element: Element) {
  if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden")?.toLowerCase() === "true") return true;
  if (element.localName.toLowerCase() === "input" && element.getAttribute("type")?.toLowerCase() === "hidden") return true;
  if (!element.hasAttribute("style")) return false;
  // ENML is XML and has no HTMLElement.style. Parse only this declaration
  // list on a detached element, without applying the source stylesheet.
  let style = (element as HTMLElement).style;
  if (!style) {
    style = document.createElement("span").style;
    style.cssText = element.getAttribute("style") ?? "";
  }
  return style.display.toLowerCase() === "none" || /^(hidden|collapse)$/i.test(style.visibility);
}

export const orderedList = (list: Element) => counterFor(list, hidden);

export function listItem(item: Element, text: string, counter?: ReturnType<typeof orderedList>) {
  const start = listStart(item, hidden);
  if (start?.nested) {
    // A label-free parent consumes its number without lending it to a child.
    counter?.(item, true);
    return text ? `\n${text}` : "";
  }
  const todo = /^- \[([ x])\]\s*/.exec(text);
  const check = start?.checkbox;
  const mark = todo?.[1] ?? (check && (check.hasAttribute("checked") ? "x" : " "));
  const number = counter?.(item, mark !== undefined || text.includes("\n") || !text);
  if (!text) return "";
  if (mark !== undefined)
    return "\n- [" + mark + "] " + (number ?? "") + text.slice(todo?.[0].length ?? 0);
  return "\n" + (number ?? "- ") + text;
}
