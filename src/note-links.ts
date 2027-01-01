import { getLocale, t } from "@zicode/studio-sdk";
import { markdownProse } from "./markdown-prose";
import type { NoteSummary } from "./notesLogic";
import { wikiLabel, wikiTitleUrl, wikiTokens } from "./wiki-markdown";

const noteProtocol = "zicode-note://";
type LinkTitles = Map<string, [url: string, title: string]>;
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const REFERENCE = new RegExp(`^(${ID})/(${ID})(?:#(.*))?$`, "i");
const originalLinkTitles = new WeakMap<HTMLAnchorElement, string | null>();

export const linkTitleKey = (title: string) => title.trim().toLowerCase();

export type NoteLinkChoice = { note: NoteSummary; duplicate: boolean };
export type NoteLinkAnchor = { value: string; start: number; cursor: number };

function selectedNoteLink({ note, duplicate }: NoteLinkChoice, alias?: string) {
  const { title, notebookId, id } = note;
  // A title that uses wiki syntax, Markdown formatting or an ID pair cannot
  // safely represent the chosen destination by itself.
  if (!duplicate && !/[|[\]\\()\x60*_~&<>\r\n]|https?:\/\//i.test(title) && !REFERENCE.test(title))
    return "[[" + title + (alias === undefined ? "" : "|" + alias) + "]]";
  const label = wikiLabel(alias?.trim() || title);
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
  section?: string;
  ambiguous?: boolean;
} {
  if (!href.startsWith(noteProtocol)) return {};
  let value: string;
  try {
    value = decodeURIComponent(href.slice(noteProtocol.length));
  } catch {
    return {};
  }
  // An encoded # belongs to a wiki title. Only a literal separator after
  // an ID pair denotes a section written by the library importer.
  const reference = REFERENCE.exec(value);
  if (reference && (reference[3] === undefined || href.includes("#"))) {
    const target = { notebookId: reference[1].toLowerCase(), id: reference[2].toLowerCase() };
    const section = reference[3];
    if (section === undefined) return { target };
    return /^[\p{L}\p{N}-]+$/u.test(section) ? { target, section } : {};
  }
  if (!notes) return {};
  const title = linkTitleKey(value);
  const matches = notes.filter((note) => linkTitleKey(note.title) === title);
  const local = matches.filter((note) => note.notebookId === notebookId);
  const candidates = local.length ? local : matches;
  return candidates.length === 1
    ? { note: candidates[0], target: candidates[0] }
    : { ambiguous: candidates.length > 1 };
}

export function wikilinkMarkdown(content: string, titles?: LinkTitles): string {
  // Give each titled ID link a distinct temporary address. Never expose its
  // title to Markdown parsing or confuse repeated links to the same note.
  let marker = noteProtocol + "\uE024";
  while (titles && content.includes(marker)) marker += "\uE024";
  const lines = content.split("\n");
  const { kinds, codeEnd, links } = markdownProse(lines, true);
  let skip: ReturnType<typeof codeEnd>;
  return lines.map((line, row) => {
    // The SDK renders blockquotes as inline Markdown. Protect literal
    // punctuation there so a code sample can't become an active link.
    if (kinds[row] === "quote") return line.replace(/[\\[\]*_&|~%:\x60]/g, "\\$&");
    if (kinds[row] !== "prose" || (skip && row < skip.row)) return line;
    const tokens = wikiTokens();
    if (skip?.row === row) tokens.lastIndex = skip.end;
    const explicit = links(row, tokens.lastIndex);
    let result = "", start = 0;
    for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
      const [match, target] = token;
      if (match[0] === "\x60") {
        skip = codeEnd(row, tokens.lastIndex, match.length);
        if (!skip) continue;
        if (skip.row > row) break;
        tokens.lastIndex = skip.end;
        continue;
      }
      const link = explicit?.(token.index);
      if (link) {
        result += line.slice(start, token.index) + link.label;
        start = link.address;
        const url = link.target;
        if (titles && link.title !== undefined && line[token.index - 1] !== "!" &&
            url.startsWith(noteProtocol) && REFERENCE.test(url.slice(noteProtocol.length))) {
          const key = marker + titles.size;
          titles.set(key, [url, link.title.replace(/\\([!-/:-@[-\x60{-~])/g, "$1")]);
          result += "(" + key + ")";
          start = link.next;
        }
        tokens.lastIndex = link.next;
        continue;
      }
      if (!target) continue;
      const [name, ...alias] = target.split("|");
      const title = name.trim();
      if (!title) continue;
      const label = wikiLabel(alias.length ? alias.join("|") : title);
      result += line.slice(start, token.index) + "[" + label + "](" + wikiTitleUrl(title) + ")";
      start = tokens.lastIndex;
    }
    return result + line.slice(start);
  }).join("\n");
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
export class NoteLinkError extends Error {
  constructor(private readonly label: string) { super(); }

  override get message() { return t(this.label); }
}

export function markUnresolvedWikilinks(
  root: HTMLElement,
  notes: NoteSummary[] | null,
  notebookId?: string,
  locale = getLocale(),
  titles?: LinkTitles,
): void {
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[href^="zicode-note://"]')) {
    let href = anchor.getAttribute("href") ?? "";
    const title = titles?.get(href);
    if (title) {
      href = title[0];
      anchor.setAttribute("href", href);
      anchor.title = title[1];
    }
    const result = resolveNoteLink(href, notes, notebookId);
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
  open: (bookId: string, noteId: string, section?: string) => Promise<void>,
  notify: (error: Error) => void,
): void {
  const result = resolveNoteLink(href, notes, notebookId);
  if (result.target) void open(result.target.notebookId, result.target.id, result.section);
  else notify(new NoteLinkError(unresolvedLabel(notes, result.ambiguous)));
}
