import { maxTagCharacters, maxTagCount } from "../../src/note-tags";
import { exceedsCharacterLimit, maxTitleCharacters, NoteFieldError, textPrefix } from "../../src/note-text";
import { importMessage } from "./messages";

function fieldError(title: string, message: string, limit: number): never {
  // Show a short identifying title, never a path, a tag or the note body.
  const start = Math.max(title.lastIndexOf("/"), title.lastIndexOf("\\")) + 1;
  const name = textPrefix(title.slice(start), 36, "…").replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").trim();
  throw new NoteFieldError(message.replace("{limit}", String(limit)).replace("{name}", () => name || "…"));
}

export function checkImportTitle(title: string) {
  if (exceedsCharacterLimit(title, maxTitleCharacters)) {
    fieldError(title, importMessage("Shorten the title “{name}” to {limit} characters or fewer and retry."), maxTitleCharacters);
  }
}

export function checkImportTags(title: string, tags: string[]) {
  if (tags.length > maxTagCount) {
    fieldError(title, importMessage("Keep at most {limit} tags on “{name}” in the source and retry."), maxTagCount);
  }
  if (tags.some(tag => !tag.trim() || exceedsCharacterLimit(tag, maxTagCharacters))) {
    fieldError(title, importMessage("Use 1 to {limit} characters per tag on “{name}” in the source and retry."), maxTagCharacters);
  }
}
