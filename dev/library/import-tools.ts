import { readDocument } from "./document";
import { readEvernote } from "./evernote";
import { readJoplin } from "./joplin";

export { readFolder } from "./folder";
export { hasImports, importLibrary } from "./import";

export function readExternal(file: File) {
  if (/\.(?:txt|html?)$/i.test(file.name)) return readDocument(file);
  if (/\.enex$/i.test(file.name)) return readEvernote(file);
  return readJoplin(file);
}
