import { invalidLibrary, maxItems, noteBytes, tooLarge } from "./model";

const block = 512;
const decoder = new TextDecoder("utf-8", { fatal: true });

function field(bytes: Uint8Array) {
  const zero = bytes.indexOf(0);
  if (zero >= 0 && bytes.subarray(zero).some(byte => byte !== 0 && byte !== 32)) invalidLibrary();
  try {
    return decoder.decode(zero < 0 ? bytes : bytes.subarray(0, zero));
  } catch {
    return invalidLibrary();
  }
}

function octal(bytes: Uint8Array) {
  const raw = field(bytes).trim();
  if (!/^[0-7]+$/.test(raw)) invalidLibrary();
  return Number.parseInt(raw, 8);
}

// JEX uses ordinary uncompressed tar entries. Read a bounded subset in memory,
// never extract paths, and reject links, extended headers and truncated archives.
export function* jexItems(bytes: Uint8Array) {
  if (!bytes.length || bytes.length % block !== 0) invalidLibrary();
  const seen = new Set<string>();
  let cursor = 0;
  let members = 0;
  while (cursor < bytes.length) {
    const header = bytes.subarray(cursor, cursor + block);
    if (!header.some(Boolean)) {
      if (bytes.length - cursor < 2 * block || bytes.subarray(cursor).some(Boolean)) invalidLibrary();
      return;
    }
    if (++members > maxItems) tooLarge();
    const checksum = header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);
    if (checksum !== octal(header.subarray(148, 156))) invalidLibrary();
    const prefix = field(header.subarray(345, 500));
    const path = ((prefix && prefix + "/") + field(header.subarray(0, 100))).replace(/^(\.\/)+/, "");
    const size = octal(header.subarray(124, 136));
    const start = cursor + block;
    cursor = start + Math.ceil(size / block) * block;
    if (cursor > bytes.length) invalidLibrary();
    if (header[156] === 53 && !size && ["", ".", "resources", "resources/"].includes(path)) continue;
    if (![0, 48].includes(header[156])) invalidLibrary();
    const resource = path.startsWith("resources/");
    const name = resource ? path.slice("resources/".length) : path;
    if (!name || name === "." || name === ".." || /[\\/:\u0000-\u001f]/.test(name)) invalidLibrary();
    const key = path.toLowerCase();
    if (seen.has(key)) invalidLibrary();
    seen.add(key);
    const id = !resource && /^([a-f\d]{32})\.md$/i.exec(name)?.[1].toLowerCase();
    if (!id) {
      yield { resource };
      continue;
    }
    if (size > 2 * noteBytes) tooLarge();
    const body = bytes.subarray(start, start + size);
    if (body.includes(0)) invalidLibrary();
    yield { resource, id, text: field(body) };
  }
  invalidLibrary();
}
