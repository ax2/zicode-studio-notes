import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import type { ExternalNotesPreview, NotesStore } from "./notesStore";

type Book = ExternalNotesPreview["preview"][number];
const pageSize = 24;

function summarize(preview: Book[]) {
  const byId = new Map(preview.map(book => [book.id, book]));
  let notes = 0, attachments = 0, conflicts = 0;
  const rows = preview.map(book => {
    notes += book.noteCount;
    attachments += book.attachmentCount;
    conflicts += book.conflicts?.length ?? 0;
    const parents: string[] = [];
    const seen = new Set([book.id]);
    let id = book.parentId;
    while (id && !seen.has(id)) {
      seen.add(id);
      const parent = byId.get(id);
      if (!parent) break;
      parents.unshift(parent.title);
      id = parent.parentId;
    }
    const path = [...parents, book.title].join(" / ");
    return { book, path, search: path.toLowerCase() };
  });
  return { notes, attachments, conflicts, rows };
}

function Conflicts({ book, open, isolated }: { book: Book; open: boolean; isolated: boolean }) {
  const [limit, setLimit] = useState(pageSize);
  const items = book.conflicts;
  if (!items?.length) return null;
  return (
    <details open={open}>
      <summary>{t("Conflicting notes")} ({items.length})</summary>
      <ul>
        {items.slice(0, limit).map((note, index) => (
          // Conflicts are immutable for the lifetime of this review and may share a title.
          <li key={index}>
            <strong>{note.title}</strong>
            {note.sameTitle && <> · {t("Same note title in this notebook")}</>}
            {note.sameContent && <> · {t(isolated ? "Same text" : "Same content and linked attachments")}</>}
            <span> · {note.existingNotebook} / {note.existingTitle}</span>
          </li>
        ))}
      </ul>
      {items.length > limit && <button type="button" className="ui-button ui-button--secondary"
        onClick={() => setLimit(limit + pageSize)}>{t("Show more conflicts")}</button>}
    </details>
  );
}

function ReviewList({ summary, isolated }: { summary: ReturnType<typeof summarize>; isolated: boolean }) {
  const [query, setQuery] = useState("");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const search = query.trim().toLowerCase();
  const filtered = !!search || onlyConflicts;
  const rows = summary.rows.filter(({ book, search: path }) =>
    (!onlyConflicts || book.conflicts?.length) && path.includes(search));
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [search, onlyConflicts]);
  return (
    <div className="notes-review-list">
      {(summary.rows.length > 1 || summary.conflicts > 0) && (
        <div className="notes-review-tools">
          <input type="search" className="ui-input" value={query}
            placeholder={t("Find a notebook by path")} aria-label={t("Find a notebook by path")}
            onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
          {summary.conflicts > 0 && <button type="button" className="ui-button ui-button--secondary"
            aria-pressed={onlyConflicts} onClick={() => { setOnlyConflicts(!onlyConflicts); setLimit(pageSize); }}>
            {t("Conflicts only")}
          </button>}
          {filtered && <button type="button" className="ui-button ui-button--ghost"
            onClick={() => { setQuery(""); setOnlyConflicts(false); setLimit(pageSize); }}>
            {t("Show all notebooks")}
          </button>}
        </div>
      )}
      {filtered && <p role="status">{rows.length} / {summary.rows.length} · {t("Filters change the preview only. Import applies to the whole selection.")}</p>}
      <div ref={list} className="notes-review-books" role="group" aria-label={t("Notebooks")} tabIndex={0}>
        {!rows.length && <p>{t("No matching notebooks")}</p>}
        {rows.slice(0, limit).map(({ book, path }) => (
          <div className="notes-review-book" key={book.id}>
            <div>
              <strong>{path}</strong>
              {book.titleExists && <span>{t("Same title exists")}</span>}
              <span>{t("Notes")} {book.noteCount}{book.attachmentCount > 0 && <> · {t("Attachments")} {book.attachmentCount}</>}</span>
            </div>
            <Conflicts book={book} open={onlyConflicts || summary.conflicts <= 8} isolated={isolated} />
          </div>
        ))}
        {rows.length > limit && <button type="button" className="ui-button ui-button--secondary"
          onClick={() => setLimit(limit + pageSize)}>{t("Show more notebooks")} ({limit} / {rows.length})</button>}
      </div>
    </div>
  );
}

export function NotesImportPreview({ store }: { store: NotesStore }) {
  const external = store(state => state.externalImport);
  if (!external) return null;
  return <Review key={external.report.digest} store={store} name={external.name} report={external.report} />;
}

function Review({ store, name, report }: { store: NotesStore; name: string; report: ExternalNotesPreview }) {
  const busy = store(state => state.transferBusy);
  const error = store(state => state.error);
  const isolated = store(state => state.isolated);
  const [target, setTarget] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { title.current?.focus(); }, []);
  const summary = useMemo(() => summarize(report.preview), [report.preview]);
  const hasRisk = !target && (summary.conflicts > 0 || report.duplicateReviewIncomplete);
  const allowSkip = hasRisk && !report.duplicateReviewIncomplete;
  const { commitExternalImport, cancelExternalImport, refreshExternalImport } = store.getState();
  return (
    <section className="notes-state-panel ui-card notes-review" aria-label={t("Notes import preview")} aria-busy={busy}>
      <header>
        <h1 ref={title} tabIndex={-1}>{t("Notes import preview")}</h1>
        <span>{name}</span>
      </header>
      <dl className="notes-review-totals">
        <div><dt>{t("Notebooks")}</dt><dd>{report.preview.length}</dd></div>
        <div><dt>{t("Notes")}</dt><dd>{summary.notes}</dd></div>
        <div><dt>{t("Attachments to import")}</dt><dd>{summary.attachments}</dd></div>
        <div><dt>{t("Possible duplicates")}</dt><dd>{summary.conflicts}{report.duplicateReviewIncomplete && "+"}</dd></div>
      </dl>
      {report.warnings.length > 0 && (
        <details open className="notes-review-warnings">
          <summary>{t("Items requiring review")} ({report.warnings.length})</summary>
          <ul>{report.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </details>
      )}
      {Boolean(report.targetNotebooks?.length) && (
        <label>
          {t("Import into notebook")}{" "}
          <select className="ui-input" disabled={busy} value={target} onChange={event => setTarget(event.target.value)}>
            <option value="">{t("Create a new notebook")}</option>
            {report.targetNotebooks?.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
          </select>
        </label>
      )}
      {!target && <ReviewList summary={summary} isolated={isolated} />}
      <footer>
        <p>{t(target ? "A new note will be added to the selected notebook." : "Import creates new copies. Existing notebooks keep their content.")}</p>
        {report.duplicateReviewIncomplete && <p role="status">{t("The duplicate scan is incomplete. You can still import copies.")}</p>}
        {error && <p className="notes-form-error" role="alert">{error.message}</p>}
        <div className="notes-review-tools">
          {error ? <button type="button" className="ui-button ui-button--primary" disabled={busy}
            onClick={() => void refreshExternalImport()}>{t("Refresh preview")}</button> : <>
            {allowSkip && <button type="button" className="ui-button ui-button--primary" disabled={busy}
              onClick={() => void commitExternalImport(undefined, "skip")}>{t("Skip conflicting notes")}</button>}
            <button type="button" className={allowSkip ? "ui-button ui-button--secondary" : "ui-button ui-button--primary"}
              disabled={busy} onClick={() => void commitExternalImport(target || undefined)}>
              {t(hasRisk ? "Import new copies" : "Import the selected notes")}
            </button>
          </>}
          <button type="button" className="ui-button ui-button--ghost" disabled={busy}
            onClick={cancelExternalImport}>{t("Cancel")}</button>
        </div>
      </footer>
    </section>
  );
}
