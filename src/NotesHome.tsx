import { FirstRunGuide, t } from "@zicode/studio-sdk";
import { Icon } from "./NotesControls";
import { DEFAULT_NOTE_ICON, formatRelativeTime, ICONS, stripMarkdown } from "./notesLogic";
import type { NotesStore } from "./notesStore";
import { referenceKey } from "./shortcut-repository";

export function NotesHome({ store }: { store: NotesStore }) {
  const { notebooks, notes } = store(state => state.snapshot);
  const isolated = store(state => state.isolated);
  const steps = [
    t("Create or open a note from the notebook tree"),
    t("Organize notes with tags and link them with [[titles]]."),
    t("Import existing files under Data management."),
  ];
  if (!notebooks.length) {
    return (
      <section className="notes-state-panel notes-empty-library ui-card">
        <div className="notes-empty-hero">
          <h1>{t("Your local Notes library")}</h1>
          <p>{t("Start with a notebook for your Markdown notes.")}</p>
          <button type="button" className="ui-button ui-button--primary" onClick={() => void store.getState().startNewNotebook()}>
            {t("Create notebook")}
          </button>
        </div>
        <aside className="notes-empty-quickstart" aria-label={t("Quick start")}>
          <h2>{t("Quick start")}</h2>
          <ul>{steps.map(step => <li key={step}>{step}</li>)}</ul>
        </aside>
      </section>
    );
  }

  // Work from the loaded list. Displaying the home page must not read note bodies.
  const recent = notes.slice().sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, 8);
  const books = new Map(notebooks.map(book => [book.id, book.title]));
  return (
    <section className="notes-home notes-empty-library">
      <header className="notes-home-header">
        <h1>{t("Recently edited")}</h1>
        <div className="notes-home-actions">
          <button type="button" className="ui-button ui-button--secondary" onClick={() => void store.getState().startCapture()}
            disabled={isolated} title={isolated ? t("Requires Studio Desktop") : undefined}>
            {t("Capture URL")}
          </button>
          <button type="button" className="ui-button ui-button--primary" title={t("New note") + " (Ctrl+N)"}
            onClick={() => void store.getState().newNote()}>
            <Icon svg={ICONS.plus} />{t("New note")}
          </button>
        </div>
      </header>
      {recent.length ? (
        <ul className="notes-recent-list">
          {recent.map(note => (
            <li key={referenceKey(note)}>
              <button type="button" title={note.title || t("Untitled note")} onClick={() => void store.getState().selectNote(note)}>
                <span className="notes-recent-icon" aria-hidden="true">{note.icon || DEFAULT_NOTE_ICON}</span>
                <span className="notes-recent-body">
                  <strong>{note.title || t("Untitled note")}</strong>
                  <span className="notes-recent-meta">
                    <span>{books.get(note.notebookId)}</span>
                    {note.snippet && <span>{stripMarkdown(note.snippet)}</span>}
                  </span>
                </span>
                {note.updatedAt && <time dateTime={note.updatedAt}>{formatRelativeTime(note.updatedAt)}</time>}
              </button>
            </li>
          ))}
        </ul>
      ) : <>
        <p className="notes-results-empty">{t("Create a note or import files from Data management.")}</p>
        <FirstRunGuide
          storageKey={isolated ? "notes.sample" : "notes"}
          title={t("Your local Markdown library")}
          steps={steps}
          ctaLabel={t("Start writing")}
          onCta={() => void store.getState().newNote()}
        />
      </>}
    </section>
  );
}
