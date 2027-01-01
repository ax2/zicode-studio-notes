import { type RefObject, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getLocale, t } from "@zicode/studio-sdk";
import { notebookPath } from "./notebook-tree";
import type { ExternalNotesPreview, NotesState, NotesStore } from "./notesStore";

type Book = ExternalNotesPreview["preview"][number];
const pageSize = 24;
const searchablePath = (path: string) => path.toLowerCase().split("/").map(part => part.trim()).join("/");

// Reports have no row IDs. Filtering keeps equal rows together and in source order.
function keyedRows<T>(items: T[]) {
  const counts = new Map<string, number>();
  return items.map(item => {
    const value = JSON.stringify(item);
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    return { item, key: `${count}:${value}` };
  });
}

function focusHeading(node: HTMLHeadingElement | null) {
  node?.focus();
}

function summarize(preview: Book[]) {
  const byId = new Map(preview.map(book => [book.id, book]));
  let notes = 0, attachments = 0, conflicts = 0;
  const rows = preview.map(book => {
    notes += book.noteCount;
    attachments += book.attachmentCount;
    conflicts += book.conflicts?.length ?? 0;
    const path = notebookPath(book.id, byId);
    return { book, path, search: searchablePath(path) };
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
        {keyedRows(items.slice(0, limit)).map(({ item: note, key }) => (
          <li key={key}>
            <strong>{note.title}</strong>
            {note.sameTitle && <> · {t("Same note title in this notebook")}</>}
            {note.sameContent && <> · {t(isolated ? "Same text" : "Same content and linked attachments")}</>}
            <span> · {note.candidateCount
              ? t("{count} existing notes match").replace("{count}", String(note.candidateCount))
              : note.existingNotebook + " / " + note.existingTitle}</span>
          </li>
        ))}
      </ul>
      {items.length > limit && <button type="button" className="ui-button ui-button--secondary"
        onClick={() => setLimit(limit + pageSize)}>{t("Show more conflicts")}</button>}
    </details>
  );
}

function Entries({ book, expand }: { book: Book; expand: boolean }) {
  const [limit, setLimit] = useState(pageSize);
  const [open, setOpen] = useState(expand);
  if (!book.entries?.length) return null;
  return (
    <details className="notes-review-entries" open={open}
      onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t("Preview notes")} ({book.entries.length})</summary>
      {open && <>
        <ul>
          {keyedRows(book.entries.slice(0, limit)).map(({ item: { title, snippet }, key }) =>
            <li key={key}><strong>{title}</strong>{snippet && <span>{snippet}</span>}</li>)}
        </ul>
        {book.entries.length > limit && <button type="button" className="ui-button ui-button--secondary"
          onClick={() => setLimit(limit + pageSize)}>{t("Show more notes")}</button>}
      </>}
    </details>
  );
}

function ReviewList({ summary, isolated }: { summary: ReturnType<typeof summarize>; isolated: boolean }) {
  const [query, setQuery] = useState("");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const search = query.trim().toLowerCase();
  const pathQuery = searchablePath(search);
  const filtered = !!search || onlyConflicts;
  const byNote = summary.rows.some(row => row.book.entries?.length);
  const placeholder = t(byNote ? "Find a path or note title" : "Find a notebook by path");
  const rows = summary.rows.flatMap(row => {
    const { book } = row;
    if (onlyConflicts && !book.conflicts?.length) return [];
    if (row.search.includes(pathQuery)) return [row];
    if (!byNote) return [];
    const matches = ({ title }: { title: string }) => title.toLowerCase().includes(search);
    const conflicts = book.conflicts?.filter(matches);
    const entries = book.entries?.filter(matches);
    if (!(onlyConflicts ? conflicts : entries)?.length) return [];
    return [{ ...row, book: { ...book, entries, conflicts } }];
  });
  const visibleNotes = rows.reduce((count, { book }) =>
    count + (onlyConflicts ? book.conflicts?.length ?? 0 : book.entries?.length ?? book.noteCount), 0);
  const list = useRef<HTMLElement>(null);
  function filter(nextQuery: string, conflicts: boolean) {
    if (list.current && (nextQuery.trim().toLowerCase() !== search || conflicts !== onlyConflicts)) {
      list.current.scrollTop = 0;
    }
    setQuery(nextQuery);
    setOnlyConflicts(conflicts);
    setLimit(pageSize);
  }
  return (
    <div className="notes-review-list">
      {(summary.rows.length > 1 || summary.conflicts > 0 || (byNote && summary.notes > 8)) && (
        <div className="notes-review-tools">
          <input type="search" className="ui-input" value={query}
            placeholder={placeholder} aria-label={placeholder}
            onChange={event => filter(event.target.value, onlyConflicts)} />
          {summary.conflicts > 0 && <button type="button" className="ui-button ui-button--secondary"
            aria-pressed={onlyConflicts} onClick={() => filter(query, !onlyConflicts)}>
            {t("Conflicts only")}
          </button>}
          {filtered && <button type="button" className="ui-button ui-button--ghost"
            onClick={() => filter("", false)}>
            {t("Show all notebooks")}
          </button>}
        </div>
      )}
      {filtered && <p role="status">
        {t("Notebooks")} {rows.length} / {summary.rows.length} · {t("Notes")} {visibleNotes} / {summary.notes}
        {" · "}{t("Filters change the preview only. Import applies to the whole selection.")}
      </p>}
      <section ref={list} className="notes-review-books" aria-label={t("Notebooks")}>
        {!rows.length && <p>{t("No matching notebooks")}</p>}
        {rows.slice(0, limit).map(({ book, path }) => (
          <div className="notes-review-book" key={book.id}>
            <div>
              <strong>{path}</strong>
              {book.titleExists && <span>{t("Same title exists")}</span>}
              <span>{t("Notes")} {book.noteCount}{book.attachmentCount > 0 && <> · {t("Attachments")} {book.attachmentCount}</>}</span>
            </div>
            {!onlyConflicts && <Entries key={search} book={book}
              expand={!!search || (summary.rows.length === 1 && summary.notes <= 8 && !summary.conflicts)} />}
            <Conflicts book={book} open={onlyConflicts || summary.conflicts <= 8} isolated={isolated} />
          </div>
        ))}
        {rows.length > limit && <button type="button" className="ui-button ui-button--secondary"
          onClick={() => setLimit(limit + pageSize)}>{t("Show more notebooks")} ({limit} / {rows.length})</button>}
      </section>
    </div>
  );
}

export function NotesImportPreview({ store }: { store: NotesStore }) {
  const external = store(state => state.externalImport);
  if (!external) return null;
  return <Review store={store} selection={external} />;
}

function Review({ store, selection }: { store: NotesStore; selection: NonNullable<NotesState["externalImport"]> }) {
  const { name, report } = selection;
  const locale = getLocale();
  const busy = store(state => state.transferBusy);
  const error = store(state => state.error);
  const isolated = store(state => state.isolated);
  const [target, setTarget] = useState(selection.initialTarget ?? "");
  const retry = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // The confirmation button disappears on failure. Keep the recovery actions
    // in view even when the new message pushes them below a narrow viewport.
    if (error && !busy) retry.current?.focus();
  }, [error, busy]);
  const summary = useMemo(() => summarize(report.preview), [report.preview]);
  const destination = report.targetNotebooks?.find(book => book.id === target);
  const missing = !!target && !destination;
  const { refreshExternalImport } = store.getState();
  useLayoutEffect(() => {
    // Standalone warnings and media placeholders are part of the reviewed content.
    // Refresh the preview only. The user still has to confirm the new report.
    if (isolated && !busy && !error && selection.locale !== locale) void refreshExternalImport();
  }, [isolated, busy, error, selection.locale, locale, refreshExternalImport]);
  return (
    <section className="notes-state-panel ui-card notes-review" aria-label={t("Notes import preview")} aria-busy={busy}>
      <header>
        <h1 key={report.digest} ref={focusHeading} tabIndex={-1}>{t("Notes import preview")}</h1>
        <span>{name}</span>
      </header>
      {report.sample ? (
        <div className="notes-review-sample">
          <strong>{report.sample.title}</strong>
          <p>{report.sample.text}</p>
        </div>
      ) : <dl className="notes-review-totals">
        <div><dt>{t("Notebooks")}</dt><dd>{report.preview.length}</dd></div>
        <div><dt>{t("Notes")}</dt><dd>{summary.notes}</dd></div>
        <div><dt>{t("Attachments to import")}</dt><dd>{summary.attachments}</dd></div>
        <div><dt>{t("Possible duplicates")}</dt><dd>{summary.conflicts}{report.duplicateReviewIncomplete && "+"}</dd></div>
      </dl>}
      {report.warnings.length > 0 && (
        <details open className="notes-review-warnings">
          <summary>{t("Items requiring review")} ({report.warnings.length})</summary>
          <ul>{keyedRows(report.warnings).map(({ item, key }) => <li key={key}>{item}</li>)}</ul>
        </details>
      )}
      {(missing || Boolean(report.targetNotebooks?.length)) && (
        <label className="notes-review-destination">
          {t("Import into notebook")}{" "}
          <select className="ui-input" disabled={busy} value={target} onChange={event => setTarget(event.target.value)}>
            {missing && <option value={target} disabled>{t("Choose a notebook")}</option>}
            <option value="">{t("Create a new notebook")}</option>
            {report.targetNotebooks?.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
          </select>
        </label>
      )}
      {/* Keep the selector and its focus, but never carry a write choice
          across a different destination, reviewed revision or host capability. */}
      <ImportDecision
        key={JSON.stringify([target, report.digest, !!report.updates, missing])}
        store={store}
        report={report}
        summary={summary}
        target={target}
        destination={destination}
        retry={retry}
      />
    </section>
  );
}

function ImportDecision({ store, report, summary, target, destination, retry }: {
  store: NotesStore;
  report: ExternalNotesPreview;
  summary: ReturnType<typeof summarize>;
  target: string;
  destination?: NonNullable<ExternalNotesPreview["targetNotebooks"]>[number];
  retry: RefObject<HTMLButtonElement | null>;
}) {
  const busy = store(state => state.transferBusy);
  const error = store(state => state.error);
  const isolated = store(state => state.isolated);
  const { commitExternalImport, cancelExternalImport, refreshExternalImport } = store.getState();
  const description = useId();
  const group = useId();
  const [mode, setMode] = useState<"append" | "merge" | "overwrite">("append");
  const missing = !!target && !destination;
  const risk = destination?.risk;
  const updating = mode !== "append" && !!report.updates;
  const matches = target ? risk?.sameTitle ?? 0 : report.updates?.matched ?? 0;
  const ambiguous = updating && (target ? matches > 1 : report.updates?.ambiguous);
  const hasRisk = !target && (summary.conflicts > 0 || report.duplicateReviewIncomplete);
  const allowSkip = hasRisk && !report.duplicateReviewIncomplete && !report.ambiguousLinks;
  return (
    <>
      {report.updates ? <fieldset className="notes-import-modes" disabled={busy}>
        <legend>{t("Import mode")}</legend>
        {(["append", "merge", "overwrite"] as const).map(value => (
          <label key={value}>
            <input type="radio" name={group} checked={mode === value} onChange={() => setMode(value)} />
            {t(value === "append" ? "Append" : value === "merge" ? "Merge" : "Overwrite")}
          </label>
        ))}
      </fieldset> : <p>{t("This host does not support merging or overwriting notes.")}</p>}
      {!target && <ReviewList summary={summary} isolated={isolated} />}
      <footer>
        {missing ? <p className="notes-form-error" role="alert">{t("The import destination is no longer available")}</p>
        : ambiguous ? <p role="alert" className="notes-form-error">{t("Multiple destinations match. Append copies or resolve duplicate titles first.")}</p>
        : updating ? <p id={description} role="status" className={mode === "overwrite" && matches ? "notes-review-warnings" : undefined}>
          {(destination || report.sample) && <>
            <strong>{t("Destination notebook")} {destination
              ? <bdi translate="no">{destination.title}</bdi>
              : t("Create a new notebook")}</strong><br />
          </>}
          {t(mode === "merge"
            ? "Append text and combine tags in {count} same-title note(s). Add {new} new note(s)."
            : "Replace text and tags in {count} same-title note(s). Add {new} new note(s).")
            .replace("{count}", String(matches)).replace("{new}", String(summary.notes - matches))}
        </p>
        : <p>{destination
          ? t("Add one note to “{name}”. Existing notes will not change.").replace("{name}", () => destination.title)
          : t("Import creates new copies. Existing notebooks keep their content.")}</p>}
        {risk && <div role="status" className="notes-review-warnings">
          {risk.sameTitle > 0 && <p>{t("Same title in this notebook ({count})").replace("{count}", String(risk.sameTitle))}</p>}
          {risk.sameContent > 0 && <p>{t("Same text in this notebook ({count})").replace("{count}", String(risk.sameContent))}</p>}
        </div>}
        {report.duplicateReviewIncomplete && <p role="status">{t("The duplicate scan is incomplete. You can still import copies.")}</p>}
        {!updating && report.ambiguousLinks && <p role="status" className="notes-review-warnings">
          {t("Some links have multiple possible destinations. Import copies to keep links within this batch.")}
        </p>}
        {error && <p className="notes-form-error" role="alert">{error.message}</p>}
        <div className="notes-review-tools">
          {error ? <button ref={retry} type="button" className="ui-button ui-button--primary" disabled={busy}
            onClick={() => void refreshExternalImport()}>{t("Refresh preview")}</button> : <>
            {!updating && allowSkip && <button type="button" className="ui-button ui-button--secondary" disabled={busy}
              onClick={() => void commitExternalImport(undefined, "skip")}>{t("Skip conflicting notes")}</button>}
            <button type="button" className="ui-button ui-button--primary"
              aria-describedby={updating && !ambiguous && !missing ? description : undefined}
              disabled={busy || missing || ambiguous} onClick={() => void commitExternalImport(target || undefined, updating ? mode : undefined)}>
              {t(updating ? mode === "merge" ? "Confirm merge" : "Confirm overwrite" : risk ? "Add as a copy" : hasRisk ? "Import new copies" : "Import the selected notes")}
            </button>
          </>}
          <button type="button" className="ui-button ui-button--ghost" disabled={busy}
            onClick={cancelExternalImport}>{t("Cancel")}</button>
        </div>
      </footer>
    </>
  );
}
