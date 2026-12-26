import { textPrefix } from "./note-text";

// Windows reserves these basenames even with an extension. Keep the prefix in the same budget.
const deviceName = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;

function stem(value: string, limit: number) {
  return textPrefix(value, limit).replace(/[. ]+$/, "") || "notes";
}

export function safeFileName(value: string): string {
  const clean = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[\\/:*?"<>|\u0000-\u001f\ud800-\udfff]+/gu, "-")
    .trim();
  const name = stem(clean, 120);
  return deviceName.test(name) ? "_" + stem(name, 119) : name;
}
