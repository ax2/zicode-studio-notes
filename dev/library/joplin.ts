import { t } from "@zicode/studio-sdk";
import { textPrefix } from "../../src/note-text";
import { stripMarkdown } from "../../src/notesLogic";
import { importMessage } from "./messages";
import { jexItems } from "./jex-archive";
import { joplinDates } from "./joplin-dates";
import { joplinTask } from "./joplin-task";
import { mapLinks } from "./links";
import { sectionLinks } from "./section-links";
import { readHtml } from "./markup";
import { tableWarning } from "./markup-table";
import { invalidLibrary, noNotes, noteBytes, snapshotBytes, tooLarge, validTitle, warning, type Library, type SourceBook } from "./model";

const joplinLink = /^:\/[\da-f]{32}(?:#[\p{L}\p{N}\p{M}._%~ -]+)?$/iu;
const linkId = (target: string) => target.slice(2, 34).toLowerCase();

function bodyPreview(content: string) {
  // Keep readable link text, even when the label contains escaped brackets.
  const start = textPrefix(content, 1024, "…")
    .replace(/\[((?:\\.|[^\\[\]\r\n])*)\]\(:\/[\da-f]{32}(?:#[^()\r\n]*)?\)/gi, "$1");
  return textPrefix(stripMarkdown(start).replace(/\\([\\[\]*_\x60~&!>#.+|-])/g, "$1"), 120, "…");
}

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

export async function readJoplin(file: File): Promise<Library> {
  if (!/\.jex$/i.test(file.name)) throw new Error(importMessage("Choose a TXT, HTML, JEX or ENEX file."));
  if (file.size > 70 * noteBytes) tooLarge();
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => {
    throw new Error(importMessage("Could not read the Joplin file. Choose it again and retry."));
  }));
  const books = new Map<string, SourceBook>();
  const notes = new Map<string, ReturnType<typeof readItem> & { previewText?: string }>();
  const tagNames = new Map<string, string>();
  const tags = new Map<string, Set<string>>();
  let unsupported = 0, resources = 0, locked = 0, orphaned = 0, missingLinks = 0, metadata = 0;
  let html = 0, emptyHtml = 0, media = 0, unsupportedLinks = 0, encrypted = 0;
  let tasks = 0, invalidTasks = 0, invalidDates = 0;
  let simplifiedTables = false;
  let textBytes = 0, convertedBytes = 0;
  const encoder = new TextEncoder();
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
      case "1": {
        validTitle(title);
        let previewText: string | undefined;
        const source = item.content;
        const size = encoder.encode(source).length;
        textBytes += size;
        if (size > noteBytes || textBytes > snapshotBytes) tooLarge();
        // Markdown may itself contain HTML examples. Only convert explicitly
        // marked HTML and keep Joplin IDs until duplicate handling is decided.
        const isHtml = get("markup_language") === "2";
        if (isHtml) {
          const page = readHtml(item.content, joplinLink);
          html++;
          media += page.media;
          simplifiedTables ||= page.simplifiedTables;
          unsupportedLinks += page.unsupportedLinks;
          encrypted += page.encrypted;
          item.content = page.content;
          previewText = page.previewText;
        }
        if (get("is_todo") === "1") {
          const task = joplinTask(title, get);
          tasks++;
          if (task.invalid) invalidTasks++;
          previewText = [task.summary, previewText ?? bodyPreview(item.content)].filter(Boolean).join(" · ");
          item.content = task.markdown + (item.content ? "\n\n" + item.content : "");
        }
        // A title-only task still produces a readable Markdown entry.
        if (isHtml && !item.content) emptyHtml++;
        const bytesAfter = item.content === source ? size : encoder.encode(item.content).length;
        convertedBytes += bytesAfter;
        if (bytesAfter > noteBytes || convertedBytes > snapshotBytes) tooLarge();
        notes.set(key, { ...item, previewText });
        break;
      }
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
  for (const [key, { title, content, parent, get, previewText }] of notes) {
    const bookKey = books.has(parent) ? parent : "unfiled";
    if (parent && bookKey === "unfiled") orphaned++;
    if (!books.has(bookKey)) books.set(bookKey, { key: bookKey, title: "Joplin", notes: [] });
    const names = new Set<string>();
    for (const tag of tags.get(key) ?? []) {
      const name = tagNames.get(tag);
      if (name) names.add(name);
      else unsupported++;
    }
    const { createdAt, updatedAt, invalid } = joplinDates(get);
    if (invalid) invalidDates++;
    books.get(bookKey)!.notes.push({
      key, title, content, tags: [...names], previewText,
      createdAt, updatedAt,
    });
  }
  const warnings: string[] = [];
  if (invalidDates) warnings.push(warning(importMessage("Ignored invalid dates in {count} note(s)."), invalidDates));
  if (tasks) warnings.push(warning(importMessage("Joplin tasks ({count}) will use Markdown checkboxes and UTC dates. No reminders will be set."), tasks));
  if (invalidTasks) warnings.push(warning(importMessage("Tasks with invalid dates ({count}). Check the times and any unknown completion status."), invalidTasks));
  if (html) warnings.push(warning(importMessage("Joplin HTML notes to convert to Markdown ({count}). Layout and styles may change."), html));
  if (simplifiedTables) warnings.push(tableWarning());
  if (emptyHtml) warnings.push(warning(importMessage("HTML notes with no readable text ({count}) will keep their titles and metadata only."), emptyHtml));
  if (media) warnings.push(warning(importMessage("Skipped HTML media references ({count})."), media));
  if (unsupportedLinks) warnings.push(warning(importMessage("Kept the text of {count} unsupported link(s)."), unsupportedLinks));
  if (encrypted) warnings.push(warning(importMessage("Skipped {count} encrypted section(s)."), encrypted));
  if (resources || metadata) warnings.push(warning(importMessage("Attachments requiring Studio Desktop ({count}). Only text will be imported."), Math.max(resources, metadata)));
  if (locked) warnings.push(warning(importMessage("Skipped {count} locked or encrypted item(s)."), locked));
  if (unsupported) warnings.push(warning(importMessage("Skipped {count} unsupported or deleted item(s)."), unsupported));
  if (orphaned) warnings.push(warning(importMessage("{count} item(s) have no matching parent and will be placed at the top level."), orphaned));
  const notebooks = [...books.values()];
  const section = sectionLinks(notebooks);
  for (const { content } of notes.values()) {
    mapLinks(content, (target, wiki) => {
      if (!wiki && joplinLink.test(target)) {
        const key = linkId(target);
        if (!notes.has(key) || !section(key, target, value => value)) missingLinks++;
      }
      return undefined;
    });
  }
  if (missingLinks) warnings.push(warning(importMessage("{count} unresolved link(s) will remain as written."), missingLinks));
  return {
    books: notebooks, warnings,
    relink: (note, destination) => mapLinks(note.content, (target, wiki) =>
      !wiki && joplinLink.test(target) ? section(linkId(target), target, destination) : undefined),
  };
}
