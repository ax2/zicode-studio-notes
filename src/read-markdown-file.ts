import { t } from "@zicode/studio-sdk";
import { decodeNoteText } from "./decode-note-text";

const limit = 1024 * 1024;

export async function readMarkdownFile(file: File): Promise<string> {
  if (!/\.(md|markdown)$/i.test(file.name)) throw new Error(t("Choose a .md or .markdown file."));
  if (file.size > limit) throw new Error(t("Markdown import exceeds the 1 MiB limit"));
  if (!file.size) throw new Error(t("The Markdown file is empty."));

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error(t("Could not read the Markdown file. Choose it again and retry."));
  }
  let content: string;
  try {
    content = decodeNoteText(bytes);
  } catch {
    throw new Error(t("Use UTF-8 or UTF-16 with a byte order mark for Markdown files."));
  }
  if (!content) throw new Error(t("The Markdown file is empty."));
  if (content.includes("\0")) throw new Error(t("The Markdown file contains binary data."));
  // A UTF-16 input can expand past the native limit when stored as UTF-8.
  if (new TextEncoder().encode(content).length > limit)
    throw new Error(t("Markdown import exceeds the 1 MiB limit"));
  return content;
}
