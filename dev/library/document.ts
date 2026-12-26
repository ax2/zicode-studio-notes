import { importMessage } from "./messages";
import { readHtml } from "./markup";
import { tableWarning } from "./markup-table";
import { noNotes, validTitle, warning, type Library } from "./model";
import { readTextFile } from "./text-file";

export async function readDocument(file: File): Promise<Library> {
  const raw = await readTextFile(file);
  const key = file.name;
  const stem = validTitle(file.name.replace(/\.(?:txt|html?)$/i, "").trim() || file.name);
  const warnings: string[] = [];
  const page = /\.html?$/i.test(file.name) ? readHtml(raw) : null;
  if (page) {
    warnings.push(importMessage("HTML is converted to Markdown. Layout, styles and interactive elements are omitted."));
    if (page.simplifiedTables) warnings.push(tableWarning());
    if (page.media) warnings.push(warning(importMessage("Skipped {count} media item(s)."), page.media));
    if (page.unsupportedLinks) warnings.push(warning(importMessage("Kept the text of {count} unsupported link(s)."), page.unsupportedLinks));
  }
  const title = validTitle(page?.title || stem);
  const content = page?.content ?? raw;
  if (!content.trim()) noNotes();
  return {
    books: [{ key, title: stem, notes: [{ key, title, content, tags: [] }] }],
    singleDocument: true, warnings, relink: note => note.content,
  };
}
