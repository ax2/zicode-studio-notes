import { t } from "@zicode/studio-sdk";
import { jexItems } from "./jex-archive";
import { mapLinks } from "./links";
import { invalidLibrary, noNotes, noteBytes, snapshotBytes, tooLarge, validTitle, warning, type Library, type SourceBook } from "./model";

function readItem(text: string, id: string) {
  // Only the final contiguous property block is metadata. A note may itself
  // contain a complete example of a Joplin export.
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  while (lines.at(-1) === "") lines.pop();
  let boundary = lines.length;
  while (boundary && lines[boundary - 1].trim()) boundary--;
  const fields = new Map<string, string>();
  for (const line of lines.slice(boundary)) {
    const pair = /^([a-zA-Z0-9_]+):\s*(.*)$/.exec(line);
    if (!pair || fields.has(pair[1])) invalidLibrary();
    fields.set(pair[1], pair[2].trim());
  }
  const get = (name: string) => fields.get(name) ?? "";
  if (get("id").toLowerCase() !== id || !get("type_")) invalidLibrary();
  const display = lines.slice(0, Math.max(0, boundary - 1));
  const title = display.shift() || t("Untitled note");
  if (display[0] === "") display.shift();
  return { title, get, content: display.join("\n"), parent: get("parent_id").toLowerCase() };
}

function timestamp(...values: string[]) {
  for (const value of values) {
    if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)))
      return new Date(value).toISOString();
  }
}

export async function readJoplin(file: File): Promise<Library> {
  if (!/\.jex$/i.test(file.name)) throw new Error(t("Choose a TXT, HTML, JEX or ENEX file."));
  if (file.size > 70 * noteBytes) tooLarge();
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => {
    throw new Error(t("Could not read the Joplin file. Choose it again and retry."));
  }));
  const books = new Map<string, SourceBook>();
  const notes = new Map<string, ReturnType<typeof readItem>>();
  const tagNames = new Map<string, string>();
  const tags = new Map<string, Set<string>>();
  let unsupported = 0, resources = 0, locked = 0, orphaned = 0, missingLinks = 0, metadata = 0;
  let textBytes = 0;
  for (const entry of jexItems(bytes)) {
    if (!entry.id) {
      if (entry.resource) resources++;
      else unsupported++;
      continue;
    }
    const key = entry.id;
    const item = readItem(entry.text, key);
    const { get, title, parent } = item;
    if (get("encryption_applied") === "1" || get("is_locked") === "1") {
      locked++;
      continue;
    }
    if (get("deleted_time") && !/^0+$/.test(get("deleted_time")) && Date.parse(get("deleted_time")) !== 0) {
      unsupported++;
      continue;
    }
    switch (get("type_")) {
      case "1":
        textBytes += new TextEncoder().encode(item.content).length;
        if (textBytes > snapshotBytes) tooLarge();
        notes.set(key, item);
        break;
      case "2":
        books.set(key, { key, title: validTitle(title), parent: parent || undefined, notes: [] });
        break;
      case "4": // The standalone gateway has no attachment store.
        metadata++;
        break;
      case "5":
        tagNames.set(key, title);
        break;
      case "6": {
        const noteId = get("note_id").toLowerCase();
        const assigned = tags.get(noteId) ?? new Set<string>();
        assigned.add(get("tag_id").toLowerCase());
        tags.set(noteId, assigned);
        break;
      }
      default: unsupported++;
    }
  }
  if (!notes.size) noNotes();
  for (const book of books.values()) {
    if (book.parent && !books.has(book.parent)) {
      orphaned++;
      delete book.parent;
    }
  }
  for (const [key, { title, content, parent, get }] of notes) {
    const bookKey = books.has(parent) ? parent : "unfiled";
    if (parent && bookKey === "unfiled") orphaned++;
    if (!books.has(bookKey)) books.set(bookKey, { key: bookKey, title: "Joplin", notes: [] });
    const names = new Set<string>();
    for (const tag of tags.get(key) ?? []) {
      const name = tagNames.get(tag);
      if (name) names.add(name);
      else unsupported++;
    }
    mapLinks(content, (target, wiki) => {
      if (!wiki && /^:\/[\da-f]{32}$/i.test(target) && !notes.has(target.slice(2).toLowerCase())) missingLinks++;
      return undefined;
    });
    books.get(bookKey)!.notes.push({
      key, title: validTitle(title), content, tags: [...names],
      createdAt: timestamp(get("user_created_time"), get("created_time")),
      updatedAt: timestamp(get("user_updated_time"), get("updated_time")),
    });
  }
  const warnings: string[] = [];
  if (resources || metadata) warnings.push(warning(t("{count} attachment(s) need Studio Desktop. Only text will be imported."), Math.max(resources, metadata)));
  if (locked) warnings.push(warning(t("Skipped {count} locked or encrypted item(s)."), locked));
  if (unsupported) warnings.push(warning(t("Skipped {count} unsupported or deleted item(s)."), unsupported));
  if (orphaned) warnings.push(warning(t("{count} item(s) have no matching parent and will be placed at the top level."), orphaned));
  if (missingLinks) warnings.push(warning(t("{count} unresolved link(s) will remain as written."), missingLinks));
  return {
    books: [...books.values()], warnings,
    relink: (note, destination) => mapLinks(note.content, (target, wiki) =>
      !wiki && /^:\/[\da-f]{32}$/i.test(target) ? destination(target.slice(2).toLowerCase()) : undefined),
  };
}
