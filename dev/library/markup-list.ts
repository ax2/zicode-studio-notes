import { t } from "@zicode/studio-sdk";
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
  const body = text.slice(todo?.[0].length ?? 0);
  const task = mark === undefined ? "" : "- [" + mark + "] ";
  // A marker on the opening fence makes the following lines look like prose
  // to the link scanner. Keep a visible label only for numbered steps or tasks.
  if (/^\x60{3,}\n/.test(body)) {
    const label = number?.trimEnd() ?? (task ? t("Code block") : "");
    return (label ? "\n" + task + label : "") + "\n\n" + body;
  }
  return "\n" + task + (number ?? (task ? "" : "- ")) + body;
}
