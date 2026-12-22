import { useEffect, useRef } from "react";
import { t } from "@zicode/studio-sdk";
import { highlightSegments, type NoteSummary } from "./notesLogic";
import type { NotesStore } from "./notesStore";

export function Icon({ svg }: { svg: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = svg;
  }, [svg]);
  return <span ref={ref} className="notes-btn-icon" aria-hidden="true" />;
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = highlightSegments(text, query);
  return (
    <span translate="no">
      {segments.map((segment, index) =>
        segment.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are non-reordered title slices
          <mark key={index} className="notes-search-hit">
            {segment.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are non-reordered title slices
          <span key={index}>{segment.text}</span>
        ),
      )}
    </span>
  );
}

export function PinButton({ store, note, context, beforeToggle }: {
  store: NotesStore;
  note: NoteSummary;
  context?: string;
  beforeToggle?: (button: HTMLButtonElement) => void;
}) {
  const pinned = store((state) => state.pinnedReferences.some((entry) => entry.id === note.id && entry.notebookId === note.notebookId));
  const action = t(pinned ? "Unpin from quick access" : "Pin to quick access");
  const label = context ? action + " · " + context : action;
  return (
    <button
      type="button"
      className={`notes-pin-btn${pinned ? " is-pinned" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={pinned}
      onClick={(event) => {
        event.stopPropagation();
        beforeToggle?.(event.currentTarget);
        store.getState().togglePinned(note.id, note.notebookId);
      }}
    >
      <svg className="notes-pin-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path className="notes-pin-head" d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" />
        <path d="M12 15v6" />
      </svg>
    </button>
  );
}
