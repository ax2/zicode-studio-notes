import { markdownProse } from "../../src/markdown-prose";
import { wikilinkMarkdown } from "../../src/note-links";
import { renderNoteMarkdown } from "../../src/note-markdown";
import { noteTextColors } from "../../src/note-markdown-color";
import { sectionIndex } from "../../src/note-sections";
import { hasControl, type SourceBook, type SourceNote } from "./model";

function sections(content: string) {
  const lines = content.split(/\r?\n/);
  const { kinds } = markdownProse(lines);
  const titles: string[] = [];
  let template: HTMLTemplateElement | undefined;
  for (const [i, line] of lines.entries()) {
    if (kinds[i] !== "prose") continue;
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (!heading) continue;
    if (!/[\\[\]*_\x60~<>]/.test(heading[1])) {
      titles.push(heading[1].trim());
      continue;
    }
    // Only render formatted heading lines, in an inert template. Aliases,
    // escaped punctuation and code must match what the reader actually sees.
    template ??= document.createElement("template");
    const source = wikilinkMarkdown(line);
    const colors = noteTextColors(source);
    template.innerHTML = renderNoteMarkdown(source, colors.protect);
    const element = template.content.querySelector<HTMLElement>("h1,h2,h3");
    if (!element) continue;
    colors.restore(element);
    titles.push(element.textContent?.trim() ?? "");
  }
  return sectionIndex(titles);
}

// Only inspect a referenced note on the first section lookup. Resolve before
// asking for an ID so duplicate review sees exactly the links we can write.
export function sectionLinks(books: SourceBook[]) {
  const notes = new Map<string, SourceNote>();
  const cache = new Map<string, ReturnType<typeof sections>>();
  return (key: string, target: string, destination: (key: string) => string | undefined) => {
    const hash = target.indexOf("#");
    if (hash < 0) return destination(key);
    let label: string;
    try { label = decodeURIComponent(target.slice(hash + 1)); } catch { return; }
    if (!label.trim() || hasControl(label)) return;
    let index = cache.get(key);
    if (!index) {
      if (!notes.size) for (const book of books) for (const note of book.notes) notes.set(note.key, note);
      const note = notes.get(key);
      if (!note) return;
      index = sections(note.content);
      cache.set(key, index);
    }
    const position = index.find(label);
    if (position == null) return;
    const url = destination(key);
    return url && url + "#" + encodeURIComponent(index.ids[position]);
  };
}
