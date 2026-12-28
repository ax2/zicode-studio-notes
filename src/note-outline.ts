export interface OutlineEntry {
  id: string;
  level: number;
  text: string;
}

// A real heading such as “Setup-2” owns its spelling even if a second
// “Setup” comes before it. Reserve all base names before allocating suffixes.
export function buildHeadingOutline(root: ParentNode, prefix = "note-h-"): OutlineEntry[] {
  const headings = Array.from(root.querySelectorAll("h1, h2, h3"), element => {
    const text = (element.textContent ?? "").trim();
    const name = text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-");
    const base = name.slice(0, 60) || "heading";
    return { element, text, base };
  });
  const reserved = new Set(headings.map(heading => heading.base));
  const counters = new Map<string, number>();
  return headings.map(({ element, text, base }) => {
    let index = (counters.get(base) ?? 0) + 1;
    while (index > 1 && reserved.has(base + "-" + index)) index++;
    counters.set(base, index);
    const id = prefix + (index === 1 ? base : base + "-" + index);
    element.id = id;
    return { id, level: Number(element.tagName.slice(1)), text };
  });
}

export const NOTE_PREVIEW_READING_LINE = 80;

/**
 * Pick the outline entry whose heading is currently nearest the reading line
 * (default 80px from the viewport top). Falls back to the first entry when no
 * heading has crossed the line yet.
 */
export function findActiveOutlineId(
  items: Array<{ id: string; top: number }>,
  viewportTop: number,
  line = NOTE_PREVIEW_READING_LINE,
): string | null {
  if (items.length === 0) return null;
  let active: { id: string; top: number } | null = null;
  for (const item of items) {
    if (item.top <= viewportTop + line) {
      if (!active || item.top >= active.top) active = item;
    }
  }
  return active?.id ?? items[0].id;
}
