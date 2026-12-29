import { t } from "@zicode/studio-sdk";

let graphemes: Intl.Segmenter | undefined;

// Rust counts Unicode scalar values. Input maxlength counts UTF-16 units instead.
export const maxTitleCharacters = 200;

export function exceedsCharacterLimit(value: string, limit: number) {
  return value.length > limit && (value.length > 2 * limit || [...value].length > limit);
}

export function titleTooLong(value: string) {
  return exceedsCharacterLimit(value.trim(), maxTitleCharacters);
}

export const titleLimitMessage = () =>
  t("Shorten the title to {count} characters or fewer to save this note.").replace("{count}", String(maxTitleCharacters));

export function iconIssue(icon = "") {
  const value = icon.trim();
  if (value.length > 16 || [...value].length > 8) return t("Use up to 8 characters for the icon.");
  if (/[\p{Cc}\p{Cs}]/u.test(value)) return t("Remove control characters from the icon.");
  return "";
}

export const maxNoteBytes = 1024 * 1024;

// A UTF-16 unit produces at most three UTF-8 bytes. Avoid encoding ordinary drafts.
export function exceedsByteLimit(value: string, limit: number) {
  return value.length > limit ||
    (value.length * 3 > limit && new TextEncoder().encode(value).length > limit);
}

export class NoteFieldError extends Error {}

export class NoteSizeError extends NoteFieldError {
  readonly code = "payload_too_large";
  constructor(importName?: string) {
    super(importName
      ? t("“{name}” exceeds 1 MiB including its title and tags. Shorten it or split it before importing.").replace("{name}", () => importName)
      : t("This note exceeds 1 MiB including its title and tags. Shorten the text or split it into smaller notes."));
  }
}

export function noteFieldIssue(title: string, icon: string, content: string) {
  const message = titleTooLong(title) ? titleLimitMessage() : iconIssue(icon);
  if (message) return new NoteFieldError(message);
  // The host determines the final file size, including the header and trailing newline.
  return exceedsByteLimit(content, maxNoteBytes - 1) ? new NoteSizeError() : null;
}

export function textGraphemes(value: string) {
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return graphemes.segment(value);
}

// Limits on UI text and filenames are UTF-16 lengths. Omit the entire
// grapheme containing the first excluded unit, even for a multi-emoji sequence.
export function textPrefix(value: string, limit: number, suffix = "") {
  if (value.length <= limit) return value;
  const boundary = textGraphemes(value).containing(limit)?.index ?? 0;
  return value.slice(0, boundary) + suffix;
}

export function stripMarkdown(text: string): string {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function duplicateNoteTitle(value: string) {
  const suffix = ` (${t("Duplicate")})`;
  const room = maxTitleCharacters - [...suffix].length;
  const characters = [...value];
  if (characters.length <= room) return value + suffix;
  // Reserve a scalar for the ellipsis, then find the enclosing grapheme in UTF-16.
  const offset = characters.slice(0, room - 1).join("").length;
  return textPrefix(value, offset, "…") + suffix;
}

export function conversationNoteTitle(value: string): string {
  const line = String(value).split(/\r?\n/).find(part => part.trim())?.trim();
  if (!line) return t("Conversation");
  return textPrefix(line.replace(/^#{1,6}\s+/, ""), 60, "…");
}
