import { textPrefix } from "./note-text";

// Windows reserves these basenames even with an extension. Keep the prefix in the same budget.
const deviceName = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;

function stem(value: string, limit: number) {
  return textPrefix(value, limit).replace(/[. ]+$/, "") || "notes";
}

export function safeFileName(value: string): string {
  let clean = "";
  let replacing = false;
  for (const character of String(value || "").replace(/\s+/g, " ")) {
    // Iterate by code point so an emoji stays intact and lone surrogates are rejected.
    const invalid = character.charCodeAt(0) < 32 || /[\\/:*?"<>|\ud800-\udfff]/u.test(character);
    if (!invalid) clean += character;
    else if (!replacing) clean += "-";
    replacing = invalid;
  }
  const name = stem(clean.trim(), 120);
  return deviceName.test(name) ? "_" + stem(name, 119) : name;
}
