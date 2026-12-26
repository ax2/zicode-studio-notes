import { decodeNoteText } from "../../src/decode-note-text";
import { importMessage } from "./messages";
import { noNotes, noteBytes, tooLarge } from "./model";

export async function readTextFile(file: File, limit = noteBytes) {
  if (!file.size) noNotes();
  if (file.size > limit) {
    if (limit === noteBytes) throw new Error(importMessage("TXT and HTML files must not exceed 1 MiB."));
    throw new Error(importMessage("Evernote exports must not exceed 8 MiB in standalone mode."));
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error(importMessage("Could not read the selected file. Choose it again."));
  }
  let content: string;
  try {
    content = decodeNoteText(bytes);
  } catch {
    throw new Error(importMessage("Choose a UTF-8 file or a UTF-16 file with a byte order mark."));
  }
  if (content.includes("\0")) throw new Error(importMessage("This file contains binary data."));
  if (!content.trim()) noNotes();
  if (new TextEncoder().encode(content).length > limit) tooLarge();
  return content;
}
