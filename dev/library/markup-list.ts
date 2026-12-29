export function hidden(element: Element) {
  if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return true;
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

function integer(element: Element, attribute: string) {
  const raw = element.getAttribute(attribute)?.trim();
  if (!raw || !/^[+-]?\d+$/.test(raw)) return;
  const value = Number(raw);
  if (Number.isSafeInteger(value)) return value;
}

// Each <ol> owns its counter. A normal Markdown list is renumbered from
// one by the preview, so use literal numbers for non-sequential steps.
export function orderedList(list: Element) {
  const reversed = list.hasAttribute("reversed");
  let next = integer(list, "start") ?? (reversed
    ? Array.from(list.children).filter(item => item.localName.toLowerCase() === "li" && !hidden(item)).length
    : 1);
  let explicit = reversed || next !== 1;
  return (item: Element, interrupted: boolean) => {
    const value = integer(item, "value") ?? next;
    explicit ||= interrupted || value !== next;
    next = value + (reversed ? -1 : 1);
    return value + (explicit ? "\\. " : ". ");
  };
}

// Only the first visible token of a list item may describe a task. Never
// read a field's value, import a form or infer state from a descendant list.
function taskMark(item: Element) {
  if (item.closest("form")) return;
  let parent = item;
  while (true) {
    const first = Array.from(parent.childNodes).find(node => {
      if (node.nodeType === 1) return !hidden(node as Element);
      return (node.nodeType === 3 || node.nodeType === 4) && node.nodeValue?.trim();
    });
    if (first?.nodeType !== 1) return;
    const child = first as Element;
    const name = child.localName.toLowerCase();
    if (name === "input" && child.getAttribute("type")?.toLowerCase() === "checkbox")
      return child.hasAttribute("checked") ? "x" : " ";
    if (!["label", "p", "span", "div"].includes(name)) return;
    parent = child;
  }
}

export function listItem(item: Element, text: string, counter?: ReturnType<typeof orderedList>) {
  const todo = /^- \[([ x])\]\s*/.exec(text);
  const mark = todo?.[1] ?? taskMark(item);
  const number = counter?.(item, mark !== undefined || text.includes("\n") || !text);
  if (!text) return "";
  if (mark !== undefined)
    return "\n- [" + mark + "] " + (number ?? "") + text.slice(todo?.[0].length ?? 0);
  return "\n" + (number ?? "- ") + text;
}
