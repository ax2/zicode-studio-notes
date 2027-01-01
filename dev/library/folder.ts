import { readMarkdownFile } from "../../src/read-markdown-file";
import { readStudioMarkdown } from "../studio-markdown";
import { importMessage } from "./messages";
import { folderLinks, markdown } from "./folder-links";
import {
  hasControl, invalidLibrary, maxItems, noNotes, snapshotBytes, tooLarge, validTitle, warning, type Library, type SourceBook,
} from "./model";

function pathsFor(files: File[]) {
  if (files.length > maxItems) tooLarge();
  const entries = new Map<string, File>();
  let root = "";
  let size = 0;
  let ignored = 0;
  for (const file of files) {
    const path = file.webkitRelativePath;
    const parts = path.split("/");
    if (parts.length < 2 || parts.length > 33 || parts.at(-1) !== file.name ||
        parts.some(part => !part || part === "." || part === ".." || /[\\:]/.test(part) || hasControl(part)))
      invalidLibrary();
    root ||= parts[0];
    if (parts[0] !== root) invalidLibrary();
    if (parts.slice(1).some(part => part.startsWith("."))) continue;
    if (!markdown.test(file.name)) {
      ignored++;
      continue;
    }
    if (entries.has(path)) invalidLibrary();
    size += file.size;
    if (size > snapshotBytes) tooLarge();
    entries.set(path, file);
  }
  if (!entries.size) noNotes();
  return { root, entries, ignored };
}

export async function readFolder(files: File[]): Promise<Library> {
  const { root, entries, ignored } = pathsFor(files);
  const books = new Map<string, SourceBook>();
  const paths = [...entries.keys()].sort();
  // Bound in-flight browser reads to avoid opening a large folder all at once.
  for (let i = 0; i < paths.length; i += 12) {
    const group = await Promise.all(paths.slice(i, i + 12).map(async key => {
      const file = entries.get(key)!;
      try {
        return { key, ...readStudioMarkdown(file.name, await readMarkdownFile(file)) };
      } catch (error) {
        throw new Error(file.name + " · " + (error as Error).message);
      }
    }));
    for (const { key, title, content, tags = [] } of group) {
      let parent: string | undefined;
      for (const part of key.split("/").slice(0, -1)) {
        const bookKey: string = parent ? parent + "/" + part : part;
        if (!books.has(bookKey)) {
          if (books.size >= maxItems) tooLarge();
          books.set(bookKey, { key: bookKey, title: validTitle(part), parent, notes: [] });
        }
        parent = bookKey;
      }
      books.get(parent!)!.notes.push({ key, title: validTitle(title), content, tags });
    }
  }
  const notebooks = [...books.values()];
  const { ambiguous, missingSections, relink } = folderLinks(root, notebooks);
  const warnings = ignored ? [warning(importMessage("{count} non-Markdown file(s) will be skipped. Use Studio Desktop for attachments."), ignored)] : [];
  if (ambiguous) warnings.push(warning(importMessage("Wiki links with multiple matches ({count}) will stay as written. Include a path or extension to choose the target."), ambiguous));
  if (missingSections) warnings.push(warning(importMessage("{count} unresolved link(s) will remain as written."), missingSections));
  return { books: notebooks, warnings, relink };
}
