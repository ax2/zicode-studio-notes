import { t } from "@zicode/studio-sdk";

let graphemes: Intl.Segmenter | undefined;

// Rust counts Unicode scalar values. Input maxlength counts UTF-16 units instead.
export const maxTitleCharacters = 200;

export function titleTooLong(value: string) {
  const text = value.trim();
  return text.length > maxTitleCharacters &&
    (text.length > 2 * maxTitleCharacters || [...text].length > maxTitleCharacters);
}

export const titleLimitMessage = () =>
  t("Shorten the title to {count} characters or fewer to save this note.").replace("{count}", String(maxTitleCharacters));

export function iconIssue(icon = "") {
  const value = icon.trim();
  if (value.length > 16 || [...value].length > 8) return t("Use up to 8 characters for the icon.");
  if (/[\p{Cc}\p{Cs}]/u.test(value)) return t("Remove control characters from the icon.");
  return "";
}

export function noteFieldIssue(title: string, icon: string) {
  return titleTooLong(title) ? titleLimitMessage() : iconIssue(icon);
}

export class NoteFieldError extends Error {}

// Limits on UI text and filenames are UTF-16 lengths. Omit the entire
// grapheme containing the first excluded unit, even for a multi-emoji sequence.
export function textPrefix(value: string, limit: number, suffix = "") {
  if (value.length <= limit) return value;
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const boundary = graphemes.segment(value).containing(limit)?.index ?? 0;
  return value.slice(0, boundary) + suffix;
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
