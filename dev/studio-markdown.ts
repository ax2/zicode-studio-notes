function validField(value: unknown, limit: number): value is string {
  return typeof value === "string" && !!value.trim() && [...value].length <= limit &&
    !/[\u0000-\u001f\ud800-\udfff]/u.test(value);
}

// Only consume the single-note format written by noteFrontmatter. Never take
// identifiers, source provenance or other host metadata from arbitrary YAML.
export function readStudioMarkdown(filename: string, content: string): { title: string; content: string; tags?: string[] } {
  const fallback = { title: filename.replace(/\.(md|markdown)$/i, "").trim() || filename, content };
  if (!/^---\r?\ntitle: "/.test(content)) return fallback;
  const end = /\r?\n---(?:\r?\n|$)/.exec(content);
  if (!end || end.index > 64 * 1024) return fallback;
  const [, titleLine, ...rest] = content.slice(0, end.index).split(/\r?\n/);
  try {
    const title: unknown = JSON.parse(titleLine.slice("title: ".length));
    if (!validField(title, 200)) return fallback;
    let tags: unknown = [];
    if (rest.length === 1 && rest[0].startsWith("tags: [")) {
      tags = JSON.parse(rest[0].slice("tags: ".length));
    } else if (rest.length) {
      // Older exports wrote raw tags, one per line, including numeric-looking text.
      if (rest[0] !== "tags:" || rest.length < 2 || rest.length > 21) return fallback;
      tags = rest.slice(1).map(line => line.startsWith("  - ") ? line.slice(4) : null);
    }
    if (!Array.isArray(tags) || tags.length > 20 || new Set(tags).size !== tags.length ||
        !tags.every(tag => validField(tag, 64))) return fallback;
    return { title, tags, content: content.slice(end.index + end[0].length) };
  } catch {
    // Treat malformed or unrecognized headers as part of the original document.
    return fallback;
  }
}
