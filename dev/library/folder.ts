import { t } from "@zicode/studio-sdk";
import { readMarkdownFile } from "../../src/read-markdown-file";
import { readStudioMarkdown } from "../studio-markdown";
import { mapLinks } from "./links";
import {
  invalidLibrary, maxItems, noNotes, snapshotBytes, tooLarge, validTitle, warning, type Library, type SourceBook,
} from "./model";

const markdown = /\.(?:md|markdown)$/i;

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
        parts.some(part => !part || part === "." || part === ".." || /[\\:\u0000-\u001f]/.test(part)))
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

function folderLinks(root: string, files: Map<string, File>) {
  // Only bind unambiguous names. Prefer sibling notes, then a path from
  // the selected root, then a unique basename for Obsidian wiki links.
  const aliases = new Map<string, string | null>();
  for (const key of files.keys()) {
    const stem = key.replace(markdown, "");
    for (const name of [stem, stem.slice(stem.lastIndexOf("/") + 1)]) {
      aliases.set(name, aliases.has(name) ? null : key);
    }
  }
  return (from: string, raw: string, wiki: boolean) => {
    if (!raw || /[\\?#:]/.test(raw) || raw.startsWith("/")) return;
    let path: string;
    try { path = decodeURIComponent(raw); } catch { return; }
    if (!wiki && !markdown.test(path)) return;
    const parts = from.split("/").slice(0, -1);
    for (const part of path.split("/")) {
      if (part === ".") continue;
      if (part === "..") {
        if (parts.length <= 1) return;
        parts.pop();
      } else if (!part || part.startsWith(".")) return;
      else parts.push(part);
    }
    const local = parts.join("/");
    if (files.has(local)) return local;
    if (!wiki) return;
    return aliases.get(local) ?? aliases.get(root + "/" + path) ?? aliases.get(path) ?? undefined;
  };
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
  const resolve = folderLinks(root, entries);
  const warnings = ignored ? [warning(t("{count} non-Markdown file(s) will be skipped. Use Studio Desktop for attachments."), ignored)] : [];
  return {
    books: [...books.values()], warnings,
    relink: (note, destination) => mapLinks(note.content, (target, wiki) => {
      const key = resolve(note.key, target, wiki);
      return key ? destination(key) : undefined;
    }),
  };
}
