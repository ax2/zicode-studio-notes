import type { Note } from "../../src/notesLogic";
import type { Library, SourceNote } from "./model";

type Index = Map<string, Note[]>;

function collect(index: Index, key: string, note: Note) {
  const rows = index.get(key);
  if (rows) rows.push(note);
  else index.set(key, [note]);
}

export function indexDuplicates(notes: Note[], pathFor: (id: string) => string | undefined) {
  const byTitle: Index = new Map();
  const byContent: Index = new Map();
  const byBoth = new Map<string, Index>();
  const used = new Set<Note[]>();
  const titleKey = (path: string, title: string) => path + title.trim().toLowerCase();

  for (const note of notes) {
    const path = pathFor(note.notebookId);
    const hasText = !!note.content.trim();
    if (hasText) collect(byContent, note.content, note);
    if (!path) continue;
    const key = titleKey(path, note.title);
    collect(byTitle, key, note);
    if (hasText) {
      const exact = byBoth.get(key) ?? new Map<string, Note[]>();
      collect(exact, note.content, note);
      byBoth.set(key, exact);
    }
  }

  // A null match is safe to skip, but must never be used as a link destination.
  const matches = new Map<string, Note | null>();
  function find(path: string, source: SourceNote) {
    const key = titleKey(path, source.title);
    const exact = byBoth.get(key)?.get(source.content);
    const title = byTitle.get(key);
    const body = byContent.get(source.content);
    if (!title && !body) return;
    // Prefer the intersection. Otherwise the two groups are disjoint.
    const groups = exact ? [exact] : [title, body].filter((group): group is Note[] => !!group);
    const count = groups.reduce((sum, group) => sum + group.length, 0);
    for (const group of groups) used.add(group);
    const match = count === 1 ? groups[0][0] : null;
    matches.set(source.key, match);
    return { match, count, sameTitle: !!title, sameContent: !!body };
  }

  function versions() {
    // A group can match many incoming notes. Include its revisions only once.
    return Array.from(used, group => group.map(n => [n.notebookId, n.id, n.version]).sort());
  }

  return { find, matches, versions };
}

export function hasAmbiguousLinks(library: Library, matches: Map<string, Note | null>) {
  if (![...matches.values()].includes(null)) return false;
  for (const book of library.books) {
    for (const note of book.notes) {
      if (matches.has(note.key)) continue;
      let ambiguous = false;
      library.relink(note, key => {
        if (matches.get(key) === null) ambiguous = true;
        return undefined;
      });
      if (ambiguous) return true;
    }
  }
  return false;
}
