import { useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { ConflictVersion, conflictTitle, NotesSyncConflictVersions } from "./NotesSyncConflictVersions";
import type { ConflictApplied, ConflictChoice, ConflictPage, ConflictInvoke, ConflictScope } from "./notes-sync-conflict-state";
import { useNotesSyncConflicts } from "./useNotesSyncConflicts";

function focusHeading(node: HTMLHeadingElement | null) {
  node?.focus();
}

function ConflictWarnings({ pages, selected, change }: {
  pages: ConflictPage[];
  selected: ReadonlyMap<string, ConflictChoice>;
  change: (pageIndex: number, rowIndex: number) => void;
}) {
  const [offset, setOffset] = useState(0);
  const limit = 8;
  const warnings = pages.flatMap((page, pageIndex) => page.rows.flatMap((row, rowIndex) => {
    const choice = selected.get(row.id);
    if (!choice || choice === "both") return [];
    const side = row[choice];
    if (side.exists && !side.deleted) return [];
    const other = choice === "local" ? row.remote : row.local;
    const message = choice === "local"
      ? (side.deleted ? "Local version is deleted." : "Local version is missing.")
      : (side.deleted ? "Cloud version is deleted." : "Cloud version is missing.");
    return [{ id: row.id, title: other.title || conflictTitle(row), notebook: row.notebookTitle, message, pageIndex, rowIndex }];
  }));
  if (!warnings.length) return null;

  const heading = t("Deleted or missing versions selected: {count}").replace("{count}", String(warnings.length));
  return <section className="notes-sync-warnings" aria-label={heading}>
    <h4 key={offset} tabIndex={-1} ref={focusHeading}>{heading}</h4>
    <ol start={offset + 1}>
      {warnings.slice(offset, offset + limit).map(item => <li key={item.id}>
        <strong translate="no">{item.title}</strong>
        {item.notebook && <span className="ui-muted" translate="no">{item.notebook}</span>}
        <span>{t(item.message)}</span>
        <button type="button" className="ui-button ui-button--secondary"
          aria-label={[t("Change choice"), item.notebook, item.title].filter(Boolean).join(" · ")}
          onClick={() => change(item.pageIndex, item.rowIndex)}>{t("Change choice")}</button>
      </li>)}
    </ol>
    {warnings.length > limit && <div className="ui-toolbar notes-sync-conflict-actions">
      <button type="button" className="ui-button ui-button--secondary" disabled={!offset}
        onClick={() => setOffset(offset - limit)}>{t("Previous warnings")}</button>
      <span role="status">{offset + 1}–{Math.min(offset + limit, warnings.length)} / {warnings.length}</span>
      <button type="button" className="ui-button ui-button--secondary" disabled={offset + limit >= warnings.length}
        onClick={() => setOffset(offset + limit)}>{t("Next warnings")}</button>
    </div>}
  </section>;
}

export const conflictChoiceLabels: Record<ConflictChoice, string> = { local: "Keep local", remote: "Keep cloud", both: "Keep both" };
export type ReviewProgress = "pending" | "applying" | null;
export interface ConflictReviewGuard {
  report: (progress: ReviewProgress) => void;
  confirmClose: () => Promise<boolean>;
  failed: boolean;
}

export function NotesSyncConflictsReview({ scope, enabled, statusAvailable = true, expectedTotal, current, invoke, libraryId, onApplied, onClose, guard }: {
  guard?: ConflictReviewGuard;
  scope: ConflictScope; enabled: boolean; statusAvailable?: boolean; expectedTotal?: number; current: () => boolean; invoke: ConflictInvoke; libraryId: string;
  onApplied: (result: ConflictApplied) => void; onClose: () => void;
}) {
  const review = useNotesSyncConflicts(scope, enabled && statusAvailable, current, invoke, onApplied, expectedTotal);
  const report = guard?.report;
  // Replacing one choice also invalidates consent, even if the count is unchanged.
  useLayoutEffect(() => {
    if (!report || !review.selected.size || review.applied) return;
    report(review.applying ? "applying" : "pending");
    return () => report(null);
  }, [report, review.selected, review.applying, review.applied]);

  async function close() {
    if (review.applying) return;
    if (!guard || !review.selected.size || review.applied || await guard.confirmClose()) onClose();
  }

  const pickers = useRef<(HTMLSelectElement | null)[]>([]);
  const focusRow = useRef<{ pageIndex: number; rowIndex: number } | null>(null);
  useLayoutEffect(() => {
    const target = focusRow.current;
    if (target && target.pageIndex === review.pageIndex && !review.confirming) {
      pickers.current[target.rowIndex]?.focus();
      focusRow.current = null;
    }
  }, [review.confirming, review.pageIndex]);
  const selectedCounts = { local: 0, remote: 0, both: 0 };
  for (const choice of review.selected.values()) selectedCounts[choice]++;
  return <section className="settings-section notes-sync-conflicts" aria-label={t("Resolve sync conflicts")} aria-busy={review.busy}>
    <h3 className="settings-section-title">{t("Resolve sync conflicts")}</h3>
    <p className="ui-muted">{t("Compare each version and choose explicitly. Keep both saves the other version in a separate conflict notebook with its attachments, preserving the current notes.")}</p>
    <p className="ui-muted">{t("These versions were captured by this sync conflict. Reviewing and saving choices do not connect to the cloud; the next manual sync checks any newer cloud changes again.")}</p>
    {!enabled && <p role="alert">{t("Save or discard unsaved cloud sync settings before reviewing conflicts.")}</p>}
    {review.countMismatch && <p role="alert">{t("The conflict count does not match the list. Refresh sync status before reviewing your choices.")}</p>}
    {review.failure && <p role="alert">{t(review.failure.message)}</p>}
    {review.busy && <p role="status">{t(review.applying ? "Saving conflict choices…" : "Loading…")}</p>}
    {review.applied ? <div role="status">
      <p>{t("Conflict choices are saved on this device and are waiting to upload. Use Sync now to upload them.")}</p>
      <p>{t("Conflict copies: {notes} notes in {notebooks} notebooks.").replace("{notes}", String(review.applied.copiedNotes)).replace("{notebooks}", String(review.applied.copiedNotebooks))}</p>
    </div> : <>
      {review.pages.length > 0 && <p role="status">{t("Choices: {selected} / {total}").replace("{selected}", String(review.selected.size)).replace("{total}", String(review.total))}</p>}
      {review.page?.total === 0 && <p>{t("There are no conflicts to resolve in this review.")}</p>}
      <div className="notes-sync-conflict-list">
        {review.page?.rows.map((row, index) => <fieldset key={row.id} className="ui-panel" disabled={!review.canUse}>
          <legend translate="no">{conflictTitle(row)}</legend>
          {row.notebookTitle && <p><span>{t("Notebook")}: </span><span translate="no">{row.notebookTitle}</span></p>}
          <div className="notes-sync-conflict-versions">
            <ConflictVersion label="Local version" side={{ ...row.local, text: undefined, properties: undefined }} />
            <ConflictVersion label="Cloud version" side={{ ...row.remote, text: undefined, properties: undefined }} />
          </div>
          <div className="ui-toolbar notes-sync-conflict-actions">
            <button type="button" className="ui-button ui-button--secondary" aria-expanded={review.detailId === row.id && Boolean(review.detail)} onClick={() => void review.compare(row)}>{t("Compare versions")}</button>
            <label>{t("Choose version")} <select className="ui-select" ref={node => { pickers.current[index] = node; }} value={review.selected.get(row.id) ?? ""} onChange={event => review.choose(row, event.target.value)}>
              <option value="" disabled>{t("Choose an option")}</option>
              {row.allowedChoices.map(choice => <option key={choice} value={choice}>{t(conflictChoiceLabels[choice])}</option>)}
            </select></label>
          </div>
          {review.detailId === row.id && review.detail && <NotesSyncConflictVersions item={review.detail} />}
        </fieldset>)}
      </div>
      <div className="ui-toolbar notes-sync-conflict-actions">
        {review.pageIndex > 0 && <button type="button" className="ui-button ui-button--secondary" disabled={!review.canUse} onClick={review.previous}>{t("Previous page")}</button>}
        {review.page?.nextCursor !== null && review.page && <button type="button" className="ui-button ui-button--secondary" disabled={!review.canUse} onClick={() => void review.next()}>{t("Next page")}</button>}
        {review.failure && !review.failure.blocked && <button type="button" className="ui-button ui-button--secondary" disabled={!review.canUse} onClick={() => void review.retry()}>{t("Retry loading conflicts")}</button>}
        <button type="button" className="ui-button ui-button--primary" disabled={!review.canUse || !review.complete} onClick={review.review}>{t("Review choices")}</button>
      </div>
      {review.confirming && enabled && statusAvailable && <section className="ui-panel" aria-label={t("Confirm local conflict choices")}>
        <p>{t("Save these conflict choices on this device?")}</p>
        <p>{t("Sync library ID")}: <span translate="no">{libraryId}</span></p>
        <ul>{(["local", "remote", "both"] as const).map(choice => <li key={choice}>{t(conflictChoiceLabels[choice])}: {selectedCounts[choice]}</li>)}</ul>
        <ConflictWarnings pages={review.pages} selected={review.selected} change={(pageIndex, rowIndex) => {
          focusRow.current = { pageIndex, rowIndex };
          review.goToPage(pageIndex);
        }} />
        <p>{t("All choices will be saved together locally. Nothing is uploaded until you start another manual sync.")}</p>
        <div className="ui-toolbar notes-sync-conflict-actions">
          <button type="button" className="ui-button ui-button--primary" disabled={!review.canUse || !review.complete} onClick={() => void review.apply()}>{t("Confirm and save locally")}</button>
          <button type="button" className="ui-button ui-button--secondary" disabled={review.busy} onClick={review.cancelConfirmation}>{t("Cancel")}</button>
        </div>
      </section>}
    </>}
    {guard?.failed && <p role="alert">{t("Could not confirm. Your conflict choices are kept.")}</p>}
    <button type="button" className="ui-button ui-button--secondary" disabled={review.applying} onClick={() => void close()}>{t("Close conflict review")}</button>
  </section>;
}
