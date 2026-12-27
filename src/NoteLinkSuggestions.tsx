import { t } from "@zicode/studio-sdk";
import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useMemo, useRef } from "react";
import { linkTitleKey, selectedNoteLink } from "./note-links";
import { textPrefix } from "./note-text";
import { notebookPath } from "./notebook-tree";
import { DEFAULT_NOTE_ICON, type NoteSummary, stripMarkdown } from "./notesLogic";
import type { NotesStore } from "./notesStore";
import { referenceKey } from "./shortcut-repository";

const pageSize = 8;

export function useNoteLinkSuggestions(
  store: NotesStore,
  targets: NoteSummary[] | null,
  current: string,
  query: string,
  index: number,
) {
  const books = store(state => state.snapshot.notebooks);
  const ownTitle = store(state => state.draftTitle);
  const results = useMemo(() => {
    if (!targets) return null;
    const needle = linkTitleKey(query);
    const matches: NoteSummary[] = [];
    // Count all matches, including the unsaved editor title, before paging.
    const counts = new Map([[linkTitleKey(ownTitle), 1]]);
    for (const note of targets) {
      const title = linkTitleKey(note.title);
      if (!title.includes(needle) || referenceKey(note) === current) continue;
      matches.push(note);
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    matches.sort((a, b) => a.title.localeCompare(b.title));
    return { matches, counts, byId: new Map(books.map(book => [book.id, book])) };
  }, [targets, current, ownTitle, query, books]);

  const total = results?.matches.length ?? 0;
  const active = index >= 0 && index < total ? index : 0;
  const start = active - active % pageSize;
  const choices = useMemo(() => {
    if (!results) return [];
    const { matches, counts, byId } = results;
    return matches.slice(start, start + pageSize).map(note => {
      const duplicate = (counts.get(linkTitleKey(note.title)) ?? 0) > 1;
      const snippet = duplicate && textPrefix(stripMarkdown(note.snippet ?? ""), 48, "…");
      const detail = duplicate ? [notebookPath(note.notebookId, byId), snippet].filter(Boolean).join(" · ") : "";
      return { note, detail, markdown: selectedNoteLink(note, duplicate) };
    });
  }, [results, start]);
  return { choices, start, active, total };
}

type Suggestions = ReturnType<typeof useNoteLinkSuggestions>;

function keepEditorFocus(event: MouseEvent) {
  event.preventDefault();
}

export function handleLinkSuggestionKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  { choices, start, active, total }: Suggestions,
  highlight: (index: number) => void,
  choose: (markdown: string) => void,
) {
  if (!total) return false;
  const { key } = event;
  if (key === "ArrowDown" || key === "ArrowUp") {
    highlight((active + (key === "ArrowDown" ? 1 : -1) + total) % total);
  } else if (key === "Enter" || key === "Tab") {
    choose(choices[active - start].markdown);
  } else if (total > pageSize && (key === "PageDown" || key === "PageUp")) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    highlight(key === "PageDown" ? Math.min(start + pageSize, total - 1) : Math.max(start - pageSize, 0));
  } else return false;
  return true;
}

export function NoteLinkSuggestions({ id, suggestions, highlight, choose }: {
  id: string;
  suggestions: Suggestions;
  highlight(index: number): void;
  choose(markdown: string): void;
}) {
  const { choices, start, active, total } = suggestions;
  const panel = useRef<HTMLDivElement>(null);
  const paged = total > pageSize;
  useLayoutEffect(() => {
    if (!paged) return;
    panel.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    // Reopening after scrolling the list should leave the insertion point visible.
    const editor = panel.current?.previousElementSibling;
    if (editor instanceof HTMLTextAreaElement) editor.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [paged]);
  useLayoutEffect(() => {
    const offset = active - start;
    if (!choices[offset]) return;
    const selected = panel.current?.querySelectorAll('[role="option"]')[offset];
    selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active, choices, start]);
  if (!total) return null;
  return (
    <div ref={panel} className="notes-link-suggestions">
      {paged && <div className="notes-link-pages">
        <button type="button" className="ui-button ui-button--ghost" tabIndex={-1}
          onMouseDown={keepEditorFocus} disabled={!start} onClick={() => highlight(start - pageSize)}>{t("Previous page")}</button>
        <span aria-live="polite" aria-atomic="true">
          {start + 1}{choices.length > 1 && "–" + (start + choices.length)} / {total}
        </span>
        <button type="button" className="ui-button ui-button--ghost" tabIndex={-1}
          onMouseDown={keepEditorFocus} disabled={start + pageSize >= total} onClick={() => highlight(start + pageSize)}>{t("Next page")}</button>
      </div>}
      <div id={id} className="notes-link-options" role="listbox" aria-label={t("Link to note")} onMouseDown={keepEditorFocus}>
        {choices.map(({ note, detail, markdown }, offset) => {
          const index = start + offset;
          const identical = detail && choices.some(other =>
            other.note !== note && other.note.title === note.title && other.detail === detail);
          return (
            <button
              key={referenceKey(note)}
              id={id + "-" + index}
              type="button"
              tabIndex={-1}
              className={"notes-link-suggestion" + (index === active ? " is-active" : "")}
              role="option"
              aria-posinset={index + 1}
              aria-setsize={total}
              aria-selected={index === active}
              onMouseMove={() => highlight(index)}
              onClick={() => choose(markdown)}
            >
              <span className="notes-link-suggestion-icon" aria-hidden="true">{note.icon || DEFAULT_NOTE_ICON}</span>
              <span translate="no">
                {note.title}
                {detail && <small>{detail}{identical && " · #" + (index + 1)}</small>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
