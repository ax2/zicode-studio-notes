import { mapLinks } from "./links";
import { sectionLinks } from "./section-links";
import type { Library, SourceBook } from "./model";

export const markdown = /\.(?:md|markdown)$/i;

// undefined is a miss. null means multiple candidates at this level, so a
// broader lookup would risk silently pointing the link at a different note.
type Index = Map<string, string | null>;

export function folderLinks(root: string, books: SourceBook[]) {
  const filenames: Index = new Map();
  const stems: Index = new Map();
  const notes = books.flatMap(book => book.notes);
  let collisions = false;
  function index(lookup: Index, path: string, key: string) {
    for (const name of [path, path.slice(path.lastIndexOf("/") + 1)]) {
      if (lookup.has(name)) {
        lookup.set(name, null);
        collisions = true;
      } else lookup.set(name, key);
    }
  }
  for (const { key } of notes) {
    index(filenames, key, key);
    index(stems, key.replace(markdown, ""), key);
  }

  const section = sectionLinks(books);
  function resolve(from: string, target: string, wiki: boolean) {
    if (target.startsWith("#")) return from;
    const raw = target.split("#", 1)[0];
    if (!raw || /[\\?#:]/.test(raw)) return;
    let path: string;
    try { path = decodeURIComponent(raw); } catch { return; }
    if (/(^|\/)\.{1,2}$/.test(path)) return;
    const explicit = markdown.test(path);
    if (!wiki && !explicit) return;
    const lookup = explicit ? filenames : stems;
    const parts = from.split("/").slice(0, -1);
    let relative = false;
    for (const part of path.split("/")) {
      if (part === "." || part === "..") {
        relative = true;
        if (part === ".") continue;
        if (parts.length <= 1) return;
        parts.pop();
      } else if (!part || part.startsWith(".")) return;
      else parts.push(part);
    }
    const local = lookup.get(parts.join("/"));
    if (local !== undefined || !wiki || relative) return local;
    const rooted = lookup.get(root + "/" + path);
    return rooted !== undefined ? rooted : lookup.get(path);
  }

  let ambiguous = 0;
  let missingSections = 0;
  for (const note of notes) {
    if (!collisions && !note.content.includes("#")) continue;
    mapLinks(note.content, (target, wiki) => {
      if (!(wiki && collisions) && !target.includes("#")) return;
      const key = resolve(note.key, target, wiki);
      if (wiki && key === null) ambiguous++;
      if (key && target.includes("#") && !section(key, target, value => value)) missingSections++;
      return undefined;
    });
  }
  const relink: Library["relink"] = (note, destination) => mapLinks(note.content, (target, wiki) => {
    const key = resolve(note.key, target, wiki);
    return key ? section(key, target, destination) : undefined;
  });
  return { ambiguous, missingSections, relink };
}
