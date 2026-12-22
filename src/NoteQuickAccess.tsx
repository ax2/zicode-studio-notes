import { useRef } from "react";
import { t } from "@zicode/studio-sdk";
import { NoteShortcutSection } from "./NoteShortcutSection";
import { PinButton } from "./NotesControls";
import { DEFAULT_NOTE_ICON, type Notebook, type NoteSummary } from "./notesLogic";
import type { NotesStore } from "./notesStore";
import { referenceKey } from "./shortcut-repository";

function notebookPath(id: string, notebooks: ReadonlyMap<string, Notebook>) {
  const path: string[] = [];
  const seen = new Set<string>();
  let current: string | null | undefined = id;
  while (current && !seen.has(current)) {
    const notebook = notebooks.get(current);
    if (!notebook) break;
    seen.add(current);
    path.unshift(notebook.title);
    current = notebook.parentId;
  }
  return path.join(" / ") || id;
}

export function NoteQuickAccess({ store }: { store: NotesStore }) {
  const scope = store(state => state.shortcutsScope);
  const selected = store(state => state.selectedNote);
  const recent = store(state => state.recentNotes);
  const pinned = store(state => state.pinnedNotes);
  const sourcesOnly = store(state => state.sourceOnly);
  const snapshot = store(state => state.snapshot);
  const actions = useRef<HTMLElement>(null);
  const selectedKey = selected ? referenceKey(selected) : null;
  const recentKeys = new Set(recent.map(referenceKey));
  const pinnedKeys = new Set(pinned.map(referenceKey));
  const shortcuts = new Map<string, NoteSummary>();
  for (const note of [...pinned, ...recent]) {
    const key = referenceKey(note);
    if (!shortcuts.has(key)) shortcuts.set(key, note);
  }
  const notebookById = new Map(snapshot.notebooks.map(notebook => [notebook.id, notebook]));
  const titleGroups = new Map<string, Set<string>>();
  for (const note of [...snapshot.notes, ...shortcuts.values()]) {
    const title = note.title.trim().toLocaleLowerCase();
    const group = titleGroups.get(title) ?? new Set<string>();
    group.add(referenceKey(note));
    titleGroups.set(title, group);
  }
  function focusRemainingRow(button: HTMLButtonElement) {
    if (button.ownerDocument.activeElement !== button) return;
    const row = button.closest(".notes-shortcut-row");
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    const target = neighbor?.querySelector<HTMLElement>(".notes-shortcut-open") ?? actions.current;
    target?.focus({ preventScroll: true });
  }
  return <NoteShortcutSection key={scope} store={store} hasRows={shortcuts.size > 0} summaryRef={actions}>
    <ul className="notes-shortcut-list" aria-label={t("Quick access")}>
      {[...shortcuts].map(([key, note]) => {
        const title = note.title || t("Untitled note");
        const path = notebookPath(note.notebookId, notebookById);
        const label = title + " · " + path;
        const ambiguous = (titleGroups.get(note.title.trim().toLocaleLowerCase())?.size ?? 0) > 1;
        const isPinned = pinnedKeys.has(key);
        return <li className="notes-shortcut-row" key={key} data-pinned={isPinned || undefined}>
          <button type="button"
            className={"notes-nav-button notes-shortcut-open" + (key === selectedKey ? " active" : "")}
            aria-current={key === selectedKey ? "page" : undefined}
            aria-label={ambiguous ? label : undefined}
            title={label}
            onClick={event => {
              event.stopPropagation();
              void store.getState().selectNote(note);
            }}>
            <span className="notes-nav-item-icon" aria-hidden="true">{note.icon || DEFAULT_NOTE_ICON}</span>
            <span className="notes-shortcut-caption" translate="no">
              <span className="notes-nav-item-label">{title}</span>
              {ambiguous && <small>{path}</small>}
            </span>
          </button>
          <PinButton store={store} note={note} context={label}
            beforeToggle={button => { if (isPinned && !recentKeys.has(key)) focusRemainingRow(button); }} />
        </li>;
      })}
    </ul>
    <button type="button" className={"notes-nav-button" + (sourcesOnly ? " active" : "")}
      aria-pressed={sourcesOnly} onClick={() => void store.getState().applyFilter({ sourceOnly: true })}>
      {t("Web clips")}
    </button>
  </NoteShortcutSection>;
}
