// Windows reserves these basenames even with an extension. Keep the prefix in the same budget.
const deviceName = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;

function stem(value: string, limit: number) {
  if (value.length > limit) {
    const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value);
    // The cluster containing the first excluded UTF-16 unit must be omitted in full.
    value = value.slice(0, segments.containing(limit)?.index ?? 0);
  }
  return value.replace(/[. ]+$/, "") || "notes";
}

export function safeFileName(value: string): string {
  const clean = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[\\/:*?"<>|\u0000-\u001f\ud800-\udfff]+/gu, "-")
    .trim();
  const name = stem(clean, 120);
  return deviceName.test(name) ? "_" + stem(name, 119) : name;
}
