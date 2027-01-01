import { t } from "@zicode/studio-sdk";
import { maxNoteBytes } from "../../src/note-text";
import { checkImportTitle } from "./field-limits";
import { importMessage } from "./messages";

export interface SourceNote {
  key: string;
  title: string;
  content: string;
  previewText?: string;
  tags: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface SourceBook {
  key: string;
  title: string;
  parent?: string;
  notes: SourceNote[];
}

export interface Library {
  books: SourceBook[];
  warnings: string[];
  singleDocument?: boolean;
  // Replace only resolved references, after the destination IDs have been assigned.
  relink(note: SourceNote, destination: (key: string) => string | undefined): string;
}

export const noteBytes = maxNoteBytes;
export const snapshotBytes = 4 * noteBytes;
export const maxItems = 4096;

// Folder path components and decoded fragments must not contain C0 controls.
export function hasControl(value: string) {
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) < 32) return true;
  return false;
}

export function invalidLibrary(): never {
  throw new Error(t("The library is damaged or has an invalid notebook structure."));
}

export function tooLarge(): never {
  throw new Error(importMessage("This library exceeds the standalone import limits. Try a smaller selection or use Studio Desktop."));
}

export function validTitle(value: string) {
  if (!value.trim() || /[\0\r\n]/.test(value)) invalidLibrary();
  checkImportTitle(value);
  return value;
}

export function noNotes(): never {
  throw new Error(importMessage("No supported notes found. Choose a library with readable text notes."));
}

export function warning(message: string, count: number) {
  return message.replace("{count}", String(count));
}
