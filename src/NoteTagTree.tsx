import { useMemo, useState } from "react";
import { tagIcon, type NoteSummary } from "./notesLogic";
import type { NotesStore } from "./notesStore";

export function NoteTagTree({ store }: { store: NotesStore }) {
  const snapshot = store(state => state.snapshot);
  const scope = store(state => state.shortcutsScope);
  const groups = useMemo(() => {
    const byTag = new Map<string, NoteSummary[]>();
    for (const note of snapshot.taggedNotes ?? snapshot.notes) {
      for (const tag of new Set(note.tags)) {
        const group = byTag.get(tag);
        if (group) group.push(note);
        else byTag.set(tag, [note]);
      }
    }
    for (const group of byTag.values()) group.sort((a, b) => a.title.localeCompare(b.title));
    return byTag;
  }, [snapshot]);
  const tags = snapshot.taggedNotes ? [...groups.keys()].sort() : snapshot.tags;
  return <>{tags.map(tag => (
    <TagBranch key={JSON.stringify([scope, tag])} tag={tag} notes={groups.get(tag) ?? []} store={store} />
  ))}</>;
}

function TagBranch({ tag, notes, store }: { tag: string; notes: NoteSummary[]; store: NotesStore }) {
  const [expanded, setExpanded] = useState(false);
  const selected = store(state => state.selectedNote);
  return <details className="notes-tag-branch" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="notes-nav-button">
      <span aria-hidden="true">{tagIcon(tag)}</span>
      <span className="notes-nav-item-label" title={tag} translate="no">{tag}</span>
      <small>{notes.length}</small>
    </summary>
    {expanded && <ul>{notes.map(note => {
      const current = selected?.id === note.id && selected.notebookId === note.notebookId;
      return <li key={JSON.stringify([note.notebookId, note.id])}>
        <button type="button" className={current ? "notes-nav-button active" : "notes-nav-button"}
          aria-current={current ? "page" : undefined} title={note.title}
          onClick={() => void store.getState().selectNote(note)}>
          <span className="notes-nav-item-label" translate="no">{note.title}</span>
        </button>
      </li>;
    })}</ul>}
  </details>;
}
