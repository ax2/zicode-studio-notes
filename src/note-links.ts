import { getLocale, t } from "@zicode/studio-sdk";
import type { NoteSummary } from "./notesLogic";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const REFERENCE = new RegExp(`^(${ID})/(${ID})$`, "i");
const originalLinkTitles = new WeakMap<HTMLAnchorElement, string | null>();

export const linkTitleKey = (title: string) => title.trim().toLowerCase();

export function selectedNoteLink(note: NoteSummary, duplicate: boolean) {
  const { title, notebookId, id } = note;
  // A title that uses wiki syntax, Markdown formatting or an ID pair cannot
  // safely represent the chosen destination by itself.
  if (!duplicate && !/[|[\]\\()\x60*_~&<>\r\n]|https?:\/\//i.test(title) && !REFERENCE.test(title))
    return "[[" + title + "]]";
  const label = title.replace(/[\\[\]|\x60*_~&<>%:]/g, "\\$&");
  return "[" + label + "](zicode-note://" + notebookId + "/" + id + ")";
}

export function resolveNoteLink(
  href: string,
  notes: NoteSummary[] | null,
  notebookId?: string,
): {
  note?: NoteSummary;
  target?: Pick<NoteSummary, "notebookId" | "id">;
  ambiguous?: boolean;
} {
  if (!href.startsWith("zicode-note://")) return {};
  let value: string;
  try {
    value = decodeURIComponent(href.slice("zicode-note://".length));
  } catch {
    return {};
  }
  const reference = REFERENCE.exec(value);
  if (reference)
    return { target: { notebookId: reference[1].toLowerCase(), id: reference[2].toLowerCase() } };
  if (!notes) return {};
  const title = linkTitleKey(value);
  const matches = notes.filter((note) => linkTitleKey(note.title) === title);
  const local = matches.filter((note) => note.notebookId === notebookId);
  const candidates = local.length ? local : matches;
  return candidates.length === 1
    ? { note: candidates[0], target: candidates[0] }
    : { ambiguous: candidates.length > 1 };
}

export function wikilinkMarkdown(content: string): string {
  const lines = content.split("\n");
  let inlineTicks = 0;
  let fence: { character: string; length: number } | null = null;
  return lines
    .map((line) => {
      if (!line.trim()) inlineTicks = 0;
      const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (delimiter) {
        if (!fence) fence = { character: delimiter[1][0], length: delimiter[1].length };
        else if (
          delimiter[1][0] === fence.character &&
          delimiter[1].length >= fence.length &&
          !delimiter[2].trim()
        )
          fence = null;
        return line;
      }
      if (fence || /^( {4}|\t| {0,3}>)/.test(line)) return line;
      return line.replace(/\\.|`+|\[\[([^\]\n]+)\]\]/g, (match, target: string | undefined) => {
        if (match.startsWith("\\")) return match;
        if (match.startsWith("`")) {
          if (!inlineTicks) inlineTicks = match.length;
          else if (inlineTicks === match.length) inlineTicks = 0;
          return match;
        }
        if (inlineTicks || target === undefined) return match;
        const [name, ...alias] = target.split("|");
        const title = name.trim();
        if (!title) return match;
        const label = (alias.length ? alias.join("|").trim() : title).replace(/[\\[\]]/g, "\\$&");
        return `[${label}](zicode-note://${encodeURIComponent(title)})`;
      });
    })
    .join("\n");
}

function unresolvedLabel(notes: NoteSummary[] | null, ambiguous?: boolean) {
  if (!notes) return "Cannot check this title right now. Clear the search and filters to try again.";
  // A complete index includes the open note itself. An empty index here
  // cannot prove a title is missing, even if a filtered row looks unique.
  if (!notes.length) return "Cannot check this title right now. Use a note ID link to open the target.";
  return ambiguous
    ? "Several notes have this title. Use a note ID link to choose the target."
    : "This note does not exist yet";
}

// The banner can outlive a language switch. Keep only its translation key,
// never the list of note titles or the link the user clicked.
class NoteLinkError extends Error {
  constructor(private readonly label: string) { super(); }

  override get message() { return t(this.label); }
}

export function markUnresolvedWikilinks(
  root: HTMLElement,
  notes: NoteSummary[] | null,
  notebookId?: string,
  locale = getLocale(),
): void {
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[href^="zicode-note://"]')) {
    const result = resolveNoteLink(anchor.getAttribute("href") ?? "", notes, notebookId);
    anchor.classList.toggle("notes-wikilink-unresolved", !result.target);
    if (result.target) {
      if (!originalLinkTitles.has(anchor)) continue;
      const title = originalLinkTitles.get(anchor);
      if (title == null) anchor.removeAttribute("title");
      else anchor.title = title;
      originalLinkTitles.delete(anchor);
      continue;
    }
    if (!originalLinkTitles.has(anchor))
      originalLinkTitles.set(anchor, anchor.getAttribute("title"));
    anchor.title = t(unresolvedLabel(notes, result.ambiguous), locale);
  }
}

export function openNoteLink(
  href: string,
  notes: NoteSummary[] | null,
  notebookId: string,
  open: (bookId: string, noteId: string) => Promise<void>,
  notify: (error: Error) => void,
): void {
  const result = resolveNoteLink(href, notes, notebookId);
  if (result.target) void open(result.target.notebookId, result.target.id);
  else notify(new NoteLinkError(unresolvedLabel(notes, result.ambiguous)));
}
