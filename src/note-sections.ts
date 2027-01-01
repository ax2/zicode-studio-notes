import { headingBase, headingIds } from "./note-outline";

// A repeated title needs an explicit outline suffix. Reserve literal titles
// first so an identifier can never silently redirect to a different heading.
export function sectionIndex(titles: string[]) {
  const ids = headingIds(titles);
  const index = new Map<string, number | null>();
  titles.forEach((title, i) => {
    const label = title.toLowerCase();
    index.set(label, index.has(label) ? null : i);
  });
  ids.forEach((id, i) => {
    if (index.has(id)) return;
    const repeated = index.get(titles[i].toLowerCase()) === null;
    index.set(id, repeated && id === headingBase(titles[i]) ? null : i);
  });
  function find(label: string) {
    const position = index.get(label.trim().toLowerCase());
    // Writing the canonical ID must preserve the original lookup.
    if (position != null && index.get(ids[position]) === position) return position;
  }
  return { ids, find };
}
