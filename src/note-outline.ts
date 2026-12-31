export interface OutlineEntry {
  id: string;
  level: number;
  text: string;
}

export function headingBase(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-").slice(0, 60).replace(/[\ud800-\udbff]$/, "") || "heading";
}

// A real heading such as “Setup-2” owns its spelling even if a second
// “Setup” comes before it. Reserve all base names before allocating suffixes.
export function headingIds(titles: string[]) {
  const bases = titles.map(headingBase);
  const reserved = new Set(bases);
  const counters = new Map<string, number>();
  return bases.map(base => {
    let index = (counters.get(base) ?? 0) + 1;
    while (index > 1 && reserved.has(base + "-" + index)) index++;
    counters.set(base, index);
    return index === 1 ? base : base + "-" + index;
  });
}

export function buildHeadingOutline(root: ParentNode, prefix = "note-h-"): OutlineEntry[] {
  const headings = Array.from(root.querySelectorAll("h1, h2, h3"));
  const titles = headings.map(element => (element.textContent ?? "").trim());
  const ids = headingIds(titles);
  return headings.map((element, i) => {
    const id = prefix + ids[i];
    element.id = id;
    return { id, level: Number(element.tagName.slice(1)), text: titles[i] };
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
