import { DraftSaveAttempt } from "./DraftSaveAttempt";
import { useEffect, useState } from "react";
import { t } from "@zicode/studio-sdk";
import type { NoteDraft } from "./draft-repository";
import type { NotesStore } from "./notesStore";
import { IncomingDraftEditor } from "./IncomingDraftEditor";

type DiscardTarget = { id: string; revision: string };

function DraftText({ draft, onInspect }: { draft: NoteDraft; onInspect(): void }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={event => {
      onInspect();
      setOpen(event.currentTarget.open);
    }}>
      <summary>{t("Draft text")}</summary>
      {open && <>
        {draft.tags.length > 0 && <p className="ui-muted" translate="no">{draft.tags.map(tag => "#" + tag).join(" ")}</p>}
        {draft.content ? (
          <textarea className="ui-textarea" aria-label={t("Draft text")} rows={5} readOnly
            value={draft.content} translate="no" spellCheck={false} />
        ) : <p className="ui-muted">{t("No draft text")}</p>}
      </>}
    </details>
  );
}

export function NoteDraftRecovery({ store }: { store: NotesStore }) {
  const drafts = store((state) => state.recoveryDrafts);
  const pending = store((state) => state.recoveryPending);
  const busy = store((state) => state.recoveryBusy || state.editorLocked || state.transferBusy);
  const current = store((state) => (state.dirty ? state.selectedNote : null));
  const [armed, setArmed] = useState<DiscardTarget | null>(null);
  const [expanded, setExpanded] = useState(false);
  const isArmed = (draft: DiscardTarget) => armed?.id === draft.id && armed.revision === draft.revision;
  useEffect(() => {
    void store.getState().refreshDrafts();
  }, [store]);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  // Keep the collapsed recovery row mounted while typing and autosaving.
  // Transient writes must not insert/remove content above the editor.
  return (
    <section className="ui-card notes-draft-recovery" aria-label={t("Local note recovery")}>
      <details onToggle={event => {
        setExpanded(event.currentTarget.open);
        if (!event.currentTarget.open) setArmed(null);
      }}>
        <summary>
          {t("Local note recovery")} · {drafts.length}
        </summary>
        <p className="ui-muted">
          {t(
            "Recovery copies stay in this browser or desktop profile. They are not a backup or device sync. Opening a draft keeps its original version; use a copy if the note has changed.",
          )}
        </p>
        <button
          className="ui-button ui-button--secondary"
          type="button"
          disabled={busy}
          onClick={() => void store.getState().refreshDrafts()}
        >
          {t("Refresh")}
        </button>
        {drafts.map((draft) => (
          <article key={store.getState().draftRowKey(draft.id)}>
            <h3>{draft.title || t("Untitled note")}</h3>
            {draft.incoming && <IncomingDraftEditor draft={draft} store={store} busy={busy} pending={pending} />}
            {draft.attachmentMarkdown && (
              <p className="ui-muted">
                {t(
                  "The attachment was uploaded. Insert its link into the original note's current content.",
                )}
              </p>
            )}
            <p className="ui-muted">
              <time dateTime={draft.updatedAt}>{new Date(draft.updatedAt).toLocaleString()}</time>
            </p>
            {expanded && !draft.incoming && !draft.attachmentMarkdown && (
              <DraftText key={"text:" + draft.revision} draft={draft} onInspect={() => setArmed(null)} />
            )}
            {!draft.incoming && <DraftSaveAttempt key={draft.revision} draft={draft} store={store} busy={busy} pending={pending} />}
            <div className="ui-toolbar">
              {!draft.incoming && <button
                type="button"
                className="ui-button ui-button--secondary"
                disabled={
                  busy ||
                  (!draft.attachmentMarkdown &&
                    current?.id === draft.note.id &&
                    current.notebookId === draft.note.notebookId)
                }
                onClick={() => void store.getState().recoverDraft(draft.id)}
              >
                {draft.attachmentMarkdown ? t("Insert attachment link") : t("Open recovered draft")}
              </button>}
              {!draft.attachmentMarkdown && !draft.incoming && (
                <button
                  type="button"
                  className="ui-button ui-button--secondary"
                  disabled={busy || pending || !!draft.saveAttemptNotebookId}
                  onClick={() => void store.getState().recoverDraft(draft.id, true)}
                >
                  {t("Save draft as new note")}
                </button>
              )}
              <button
                type="button"
                className="ui-button ui-button--ghost"
                onClick={() => store.getState().downloadDraft(draft.id)}
              >
                {t("Download draft")}
              </button>
              <button
                type="button"
                className="ui-button ui-button--danger"
                disabled={
                  busy || (draft.incoming && pending) ||
                  (current?.id === draft.note.id && current.notebookId === draft.note.notebookId)
                }
                onClick={() => {
                  if (!isArmed(draft)) {
                    setArmed({ id: draft.id, revision: draft.revision });
                    return;
                  }
                  setArmed(null);
                  void store.getState().discardDraft(draft.id, draft.revision);
                }}
              >
                {isArmed(draft) ? t("Confirm discard draft") : t("Discard draft")}
              </button>
            </div>
          </article>
        ))}
        {pending && (
          <p role="status">
            {t("Local recovery copy is pending. Keep this window open until it finishes.")}
          </p>
        )}
      </details>
    </section>
  );
}
