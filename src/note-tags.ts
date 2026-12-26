import { t } from "@zicode/studio-sdk";

// Keep the editor and both development gateways aligned with normalize_tags.
const tagCount = 20;
const tagLength = 64;

export function tagListError(tags: string[]) {
  if (tags.length > tagCount) return t("A note can have up to {count} tags. Remove a tag or cancel this entry.")
    .replace("{count}", String(tagCount));
  if (tags.some(tag => {
    const text = tag.trim();
    return !text || text.length > tagLength * 2 || (text.length > tagLength && [...text].length > tagLength);
  })) return t("Use 1 to {count} characters per tag.").replace("{count}", String(tagLength));
  return "";
}

export function nextTagError(tags: string[], name: string) {
  return !name || tags.includes(name) ? "" : tagListError([...tags, name]);
}
