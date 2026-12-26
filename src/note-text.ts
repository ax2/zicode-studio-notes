import { t } from "@zicode/studio-sdk";

let graphemes: Intl.Segmenter | undefined;

// Limits on UI text and filenames are UTF-16 lengths. Omit the entire
// grapheme containing the first excluded unit, even for a multi-emoji sequence.
export function textPrefix(value: string, limit: number, suffix = "") {
  if (value.length <= limit) return value;
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const boundary = graphemes.segment(value).containing(limit)?.index ?? 0;
  return value.slice(0, boundary) + suffix;
}

export function conversationNoteTitle(value: string): string {
  const line = String(value).split(/\r?\n/).find(part => part.trim())?.trim();
  if (!line) return t("Conversation");
  return textPrefix(line.replace(/^#{1,6}\s+/, ""), 60, "…");
}
