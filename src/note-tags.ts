import { t } from "@zicode/studio-sdk";
import { exceedsCharacterLimit } from "./note-text";

// Keep the editor and both development gateways aligned with normalize_tags.
export const maxTagCount = 20;
export const maxTagCharacters = 64;

export function tagListError(tags: string[]) {
  if (tags.length > maxTagCount) return t("A note can have up to {count} tags. Remove a tag or cancel this entry.")
    .replace("{count}", String(maxTagCount));
  if (tags.some(tag => {
    const text = tag.trim();
    return !text || exceedsCharacterLimit(text, maxTagCharacters);
  })) return t("Use 1 to {count} characters per tag.").replace("{count}", String(maxTagCharacters));
  return "";
}

export function nextTagError(tags: string[], name: string) {
  return !name || tags.includes(name) ? "" : tagListError([...tags, name]);
}
