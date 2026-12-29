import { readMarkdownFile } from "../../src/read-markdown-file";
import { readStudioMarkdown } from "../studio-markdown";
import { checkImportTitle } from "./field-limits";
import type { Library } from "./model";
import { readDocument } from "./document";
import { readEvernote } from "./evernote";
import { readJoplin } from "./joplin";

export { readFolder } from "./folder";
export { hasImports, importLibrary } from "./import";

export async function readExternal(file: File): Promise<Library> {
  if (/\.(?:md|markdown)$/i.test(file.name)) {
    const source = readStudioMarkdown(file.name, await readMarkdownFile(file));
    checkImportTitle(source.title);
    const key = file.name;
    return {
      singleDocument: true, warnings: [], relink: note => note.content,
      books: [{ key, title: source.title, notes: [{ key, ...source, tags: source.tags ?? [] }] }],
    };
  }
  if (/\.(?:txt|html?)$/i.test(file.name)) return readDocument(file);
  if (/\.enex$/i.test(file.name)) return readEvernote(file);
  return readJoplin(file);
}
