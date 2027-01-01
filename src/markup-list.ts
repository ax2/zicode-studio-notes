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

// Look for the first visible label or sublist. An input alone is not a
// label: its state must never be applied to the first item of a child list.
export function listStart(item: Element, hidden: Hidden, remaining = 64) {
  let input: Element | undefined;
  function firstContent(parent: Element, depth: number): "label" | "list" | undefined {
    for (const node of parent.childNodes) {
      if (node.nodeType === 3 || node.nodeType === 4) {
        if (node.nodeValue?.trim()) return "label";
        continue;
      }
      if (node.nodeType !== 1) continue;
      const child = node as Element;
      if (hidden(child)) continue;
      const name = child.localName.toLowerCase();
      if (name === "ol" || name === "ul") return "list";
      if (name === "input") {
        input ??= child;
        continue;
      }
      if (["br", "style", "script", "template", "noscript"].includes(name)) continue;
      if (depth <= 1 || !["label", "p", "span", "div"].includes(name)) return "label";
      const content = firstContent(child, depth - 1);
      if (content) return content;
    }
  }

  if (remaining <= 0) return;
  if (firstContent(item, remaining) === "list") return { nested: true };
  if (input?.getAttribute("type")?.toLowerCase() === "checkbox" &&
    !input.hasAttribute("form") && !item.closest("form")) return { checkbox: input };
}
