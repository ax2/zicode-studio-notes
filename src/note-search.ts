import { stripMarkdown, textGraphemes } from "./note-text";

export interface HighlightSegment {
  text: string;
  match: boolean;
}

// Offsets in lowercased text are not necessarily offsets in the source:
// for example, İ becomes i followed by a combining dot. Walk the original
// code points only when the conversion changed the length.
function* matches(text: string, needle: string) {
  if (!needle) return;
  const folded = text.toLowerCase();
  let hit = folded.indexOf(needle);
  if (hit < 0) return;
  if (folded.length === text.length) {
    while (hit >= 0) {
      const end = hit + needle.length;
      yield { start: hit, end };
      hit = folded.indexOf(needle, end);
    }
    return;
  }
  let start = 0, end = 0, offset = 0;
  for (const point of text) {
    end += point.length;
    offset += point.toLowerCase().length;
    if (offset <= hit) start = end;
    if (offset < hit + needle.length) continue;
    yield { start, end };
    hit = folded.indexOf(needle, offset);
    if (hit < 0) return;
    start = end;
  }
}

export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = query.trim().toLowerCase();
  if (!text || !needle) return [{ text, match: false }];
  const pieces: HighlightSegment[] = [];
  let cursor = 0;
  const glyphs = textGraphemes(text);
  for (const { start, end } of matches(text, needle)) {
    const left = glyphs.containing(start)!.index;
    const last = glyphs.containing(end - 1)!;
    const right = last.index + last.segment.length;
    if (right <= cursor) continue;
    if (left > cursor) pieces.push({ text: text.slice(cursor, left), match: false });
    pieces.push({ text: text.slice(Math.max(cursor, left), right), match: true });
    cursor = right;
  }
  if (!cursor || cursor < text.length) pieces.push({ text: text.slice(cursor), match: false });
  return pieces;
}

const snippetLimit = 120;

type Hit = { start: number; end: number };

// An imported link can have a destination longer than the entire excerpt.
// Only compact a complete link if the hit is inside its label. A search for
// the URL or the original Markdown still gets the source text.
function labelExcerpt(text: string, hit: Hit) {
  const offset = text.slice(hit.end, hit.end + snippetLimit).indexOf("](");
  if (offset < 0) return;
  const close = hit.end + offset;
  const open = text.lastIndexOf("[", hit.start);
  if (open < 0 || open === hit.start || /[\[\]\r\n]/.test(text.slice(open + 1, close))) return;
  let depth = 1;
  for (let i = close + 2; i < text.length; i++) {
    if (text[i] === "\r" || text[i] === "\n") return;
    if (text[i] === "\\") {
      if (text[i + 1] === "(" || text[i + 1] === ")" || text[i + 1] === "\\") i++;
    } else if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      depth--;
      if (depth) continue;
      const plain = text.slice(0, open) + text.slice(open + 1, close) + text.slice(i + 1);
      return excerpt(plain, { start: hit.start - 1, end: hit.end - 1 });
    }
  }
}

export function matchingExcerpt(text: string, needle: string) {
  const hit = matches(text, needle).next().value;
  if (hit) return labelExcerpt(text, hit) ?? excerpt(text, hit);
}

// Put the first hit near the front of a single-line result. Reserve room
// for both ellipses and avoid taking context from a different line.
function excerpt(text: string, hit: Hit) {
  const glyphs = textGraphemes(text);
  const context = Math.max(0, Math.min(8, snippetLimit - 2 - (hit.end - hit.start)));
  const offset = Math.max(0, hit.start - context);
  const leading = text.slice(offset, hit.start);
  const first = offset + Math.max(leading.lastIndexOf("\n"), leading.lastIndexOf("\r")) + 1;
  const edge = glyphs.containing(first)!;
  const next = edge.index + edge.segment.length;
  // If we cut a long grapheme, move toward the hit without skipping it.
  const start = edge.index < first && next <= hit.start ? next : edge.index;
  const prefix = start ? "…" : "";
  const width = snippetLimit - prefix.length;
  const lineBreak = text.slice(hit.end, start + width).search(/[\r\n]/);
  const limit = lineBreak < 0 ? text.length : hit.end + lineBreak;
  if (limit === text.length && text.length <= start + width) return prefix + text.slice(start);
  const end = glyphs.containing(Math.min(limit, start + width - 1))!.index;
  return prefix + text.slice(start, end) + "…";
}

// Stripping Markdown can hide a match inside code, punctuation or a URL.
export function searchResultText(snippet: string, query: string) {
  const plain = stripMarkdown(snippet);
  const needle = query.trim().toLowerCase();
  if (!needle || plain === snippet) return plain;
  // Underscores in identifiers are literal. Stripping them can invent an
  // extra hit (checkId = late_check_id) even if the real hit survives.
  const rawHit = snippet.toLowerCase().includes(needle);
  if (rawHit !== plain.toLowerCase().includes(needle) || /[\p{L}\p{N}]_+[\p{L}\p{N}]/u.test(snippet))
    return snippet.trim();
  return plain;
}
