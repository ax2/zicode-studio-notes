import { t } from "@zicode/studio-sdk";
import { useLayoutEffect, useMemo, useRef } from "react";
import { linkTitleKey, selectedNoteLink } from "./note-links";
import { textPrefix } from "./note-text";
import { notebookPath } from "./notebook-tree";
import { DEFAULT_NOTE_ICON, type NoteSummary, stripMarkdown } from "./notesLogic";
import type { NotesStore } from "./notesStore";
import { referenceKey } from "./shortcut-repository";

export function useNoteLinkSuggestions(
  store: NotesStore,
  targets: NoteSummary[] | null,
  current: string,
  query: string,
) {
  const books = store(state => state.snapshot.notebooks);
  const ownTitle = store(state => state.draftTitle);
  return useMemo(() => {
    if (!targets) return [];
    const needle = linkTitleKey(query);
    const matches: NoteSummary[] = [];
    // The editor title can change before saving. Count it and every matching
    // title beyond the display limit, even though we never suggest this note.
    const counts = new Map([[linkTitleKey(ownTitle), 1]]);
    for (const note of targets) {
      const title = linkTitleKey(note.title);
      if (!title.includes(needle) || referenceKey(note) === current) continue;
      matches.push(note);
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    const byId = new Map(books.map(book => [book.id, book]));
    const choices = matches
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 8);
    return choices.map(note => {
      const duplicate = (counts.get(linkTitleKey(note.title)) ?? 0) > 1;
      const snippet = duplicate && textPrefix(stripMarkdown(note.snippet ?? ""), 48, "…");
      const detail = duplicate ? [notebookPath(note.notebookId, byId), snippet].filter(Boolean).join(" · ") : "";
      return { note, detail, markdown: selectedNoteLink(note, duplicate) };
    });
  }, [targets, current, ownTitle, query, books]);
}

type Choice = ReturnType<typeof useNoteLinkSuggestions>[number];

export function NoteLinkSuggestions({ id, choices, active, highlight, choose }: {
  id: string;
  choices: Choice[];
  active: number;
  highlight(index: number): void;
  choose(markdown: string): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const selected = list.current?.querySelector('[aria-selected="true"]');
    selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active, choices.length]);
  if (!choices.length) return null;
  return (
    <div ref={list} id={id} className="notes-link-suggestions" role="listbox" aria-label={t("Link to note")}>
      {choices.map(({ note, detail, markdown }, index) => {
        const identical = detail && choices.some(other =>
          other.note !== note && other.note.title === note.title && other.detail === detail);
        return (
          <button
            key={referenceKey(note)}
            id={id + "-" + index}
            type="button"
            className={"notes-link-suggestion" + (index === active ? " is-active" : "")}
            role="option"
            aria-selected={index === active}
            onMouseDown={event => event.preventDefault()}
            onMouseEnter={() => highlight(index)}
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
  );
}
