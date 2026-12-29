import { t } from "@zicode/studio-sdk";
import { normalizeEnmlCharacters } from "./enml-characters";
import { importMessage } from "./messages";
import { convertMarkup } from "./markup";
import { tableWarning } from "./markup-table";
import { maxItems, noNotes, noteBytes, snapshotBytes, tooLarge, validTitle, warning, type Library, type SourceNote } from "./model";
import { readTextFile } from "./text-file";

function invalidExport(): never {
  throw new Error(importMessage("This Evernote export is invalid or contains unsupported XML. No notes were imported."));
}

// Standard Evernote exports include a reference to the public DTD. Discard
// that declaration locally. Never pass a doctype or entity declaration to XML.
function parse(source: string, root: "en-export" | "en-note") {
  const text = source.replace(
    /<!DOCTYPE\s+(?:en-export|en-note)\s+SYSTEM\s+(["'])https?:\/\/xml\.evernote\.com\/pub\/(?:evernote-export\d*|enml2)\.dtd\1\s*>/gi, "",
  );
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text) || /<\?xml-stylesheet\b/i.test(text)) invalidExport();
  const xml = new DOMParser().parseFromString(text.trim(), "application/xml");
  if (xml.doctype || xml.documentElement?.nodeName !== root || xml.getElementsByTagName("parsererror").length) invalidExport();
  return xml.documentElement;
}

function date(value: string) {
  const parts = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (!parts) return;
  const [, year, month, day, hour, minute, second] = parts;
  const iso = year + "-" + month + "-" + day + "T" + hour + ":" + minute + ":" + second + ".000Z";
  if (Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString() === iso) return iso;
}

function fields(note: Element) {
  const metadata = new Map<string, string>();
  const tags = new Set<string>();
  let resources = 0;
  for (const field of note.children) {
    const name = field.nodeName;
    if (name === "resource") { resources++; continue; }
    if (name === "tag") {
      const tag = field.textContent?.trim();
      if (tag) tags.add(tag);
      continue;
    }
    if (!["content", "title", "created", "updated"].includes(name)) continue;
    if (metadata.has(name) || field.childElementCount) invalidExport();
    metadata.set(name, field.textContent?.trim() ?? "");
  }
  return { tags: [...tags], resources, get: (name: string) => metadata.get(name) ?? "" };
}

export async function readEvernote(file: File): Promise<Library> {
  // Limit DOM allocation even when most of the export is base64 attachments.
  const source = await readTextFile(file, 8 * noteBytes);
  const root = parse(source, "en-export");
  if (root.childElementCount > maxItems) tooLarge();
  const notes: SourceNote[] = [];
  let media = 0, encrypted = 0, links = 0, invalidDates = 0, size = 0;
  let simplifiedTables = false;
  for (const item of root.children) {
    if (item.nodeName !== "note") invalidExport();
    const { get, tags, resources } = fields(item);
    const html = normalizeEnmlCharacters(get("content"));
    if (!html) invalidExport();
    const body = convertMarkup(parse(html, "en-note"));
    media += Math.max(resources, body.media);
    encrypted += body.encrypted;
    links += body.unsupportedLinks;
    simplifiedTables ||= body.simplifiedTables;
    const createdAt = date(get("created"));
    const updatedAt = date(get("updated"));
    if ((get("created") && !createdAt) || (get("updated") && !updatedAt)) invalidDates++;
    const title = validTitle(get("title") || t("Untitled note"));
    size += new TextEncoder().encode(body.content).length;
    if (size > snapshotBytes) tooLarge();
    notes.push({
      key: String(notes.length), title, tags, content: body.content, previewText: body.previewText, createdAt, updatedAt,
    });
  }
  if (!notes.length) noNotes();
  const title = validTitle(file.name.replace(/\.enex$/i, "").trim() || "Evernote");
  const warnings = [importMessage("Evernote text is converted to Markdown. Layout and styles may change.")];
  if (simplifiedTables) warnings.push(tableWarning());
  if (media) warnings.push(warning(importMessage("Skipped {count} media item(s)."), media));
  if (encrypted) warnings.push(warning(importMessage("Skipped {count} encrypted section(s)."), encrypted));
  if (links) warnings.push(warning(importMessage("Kept the text of {count} unsupported link(s)."), links));
  if (invalidDates) warnings.push(warning(importMessage("Ignored invalid dates in {count} note(s)."), invalidDates));
  return { books: [{ key: file.name, title, notes }], warnings, relink: note => note.content };
}
