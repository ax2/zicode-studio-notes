type Hidden = (element: Element) => boolean;

function integer(element: Element, attribute: string) {
  const raw = element.getAttribute(attribute)?.trim();
  if (!raw || !/^[+-]?\d+$/.test(raw)) return;
  const value = Number(raw);
  if (Number.isSafeInteger(value)) return value;
}

// Each <ol> owns its counter. A normal Markdown list is renumbered from
// one by the preview, so use literal numbers for non-sequential steps.
export function orderedList(list: Element, hidden: Hidden) {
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

// Use the source structure, not the rendered text. A parent's label can
// look just like a numbered child. Never inspect a form field's value.
export function listStart(item: Element, hidden: Hidden, remaining = Infinity) {
  let parent = item;
  while (remaining-- > 0) {
    const first = Array.from(parent.childNodes).find(node => {
      if (node.nodeType === 1) return !hidden(node as Element);
      return (node.nodeType === 3 || node.nodeType === 4) && node.nodeValue?.trim();
    });
    if (first?.nodeType !== 1) return;
    const child = first as Element;
    const name = child.localName.toLowerCase();
    if (name === "ul" || name === "ol") return { nested: true };
    if (name === "input" && child.getAttribute("type")?.toLowerCase() === "checkbox" && !item.closest("form"))
      return { checkbox: child };
    if (!["label", "p", "span", "div"].includes(name)) return;
    parent = child;
  }
}
