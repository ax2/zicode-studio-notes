import { getLocale, t } from "@zicode/studio-sdk";
import type { NoteSummary } from "./notesLogic";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const REFERENCE = new RegExp(`^(${ID})/(${ID})$`, "i");
const originalLinkTitles = new WeakMap<HTMLAnchorElement, string | null>();

export const linkTitleKey = (title: string) => title.trim().toLowerCase();

export type NoteLinkChoice = { note: NoteSummary; duplicate: boolean };
export type NoteLinkAnchor = { value: string; start: number; cursor: number };

function wikiLabel(text: string) {
  return text.trim().replace(/[\\[\]]/g, "\\$&");
}

function selectedNoteLink({ note, duplicate }: NoteLinkChoice, alias?: string) {
  const { title, notebookId, id } = note;
  // A title that uses wiki syntax, Markdown formatting or an ID pair cannot
  // safely represent the chosen destination by itself.
  if (!duplicate && !/[|[\]\\()\x60*_~&<>\r\n]|https?:\/\//i.test(title) && !REFERENCE.test(title))
    return "[[" + title + (alias === undefined ? "" : "|" + alias) + "]]";
  const label = (alias && wikiLabel(alias)) || title.replace(/[\\[\]|\x60*_~&<>%:]/g, "\\$&");
  return "[" + label + "](zicode-note://" + notebookId + "/" + id + ")";
}

export function completeNoteLink({ value, start, cursor }: NoteLinkAnchor, choice: NoteLinkChoice) {
  // Only reuse a closing delimiter or complete alias immediately after the
  // edited title. Don't scan through prose or into a neighbouring link.
  const rest = value.slice(cursor);
  const suffix = /^(?:\|([^[\]\r\n]*))?\]\]/.exec(rest);
  const markdown = selectedNoteLink(choice, suffix?.[1]);
  return {
    next: value.slice(0, start) + markdown + rest.slice(suffix?.[0].length ?? 0),
    cursor: start + markdown.length,
  };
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
        const label = wikiLabel(alias.length ? alias.join("|") : title);
        return `[${label}](zicode-note://${encodeURIComponent(title)})`;
      });
    })
    .join("\n");
}

function unresolvedMessage(notes: NoteSummary[] | null, ambiguous?: boolean, locale = getLocale()) {
  if (!notes) return t("Cannot check this title right now. Clear the search and filters to try again.", locale);
  return ambiguous
    ? t("Several notes have this title. Use a note ID link to choose the target.", locale)
    : t("This note does not exist yet", locale);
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
    anchor.title = unresolvedMessage(notes, result.ambiguous, locale);
  }
}

export function openNoteLink(
  href: string,
  notes: NoteSummary[] | null,
  notebookId: string,
  open: (bookId: string, noteId: string) => Promise<void>,
  notify: (message: string) => void,
): void {
  const result = resolveNoteLink(href, notes, notebookId);
  if (result.target) void open(result.target.notebookId, result.target.id);
  else notify(unresolvedMessage(notes, result.ambiguous));
}
