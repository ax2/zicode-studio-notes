import { useLayoutEffect, useRef } from "react";
import { isImeComposing, t } from "@zicode/studio-sdk";
import type { NewNoteCaret, PendingNote } from "./new-note";

export function PendingNoteEditor({ draft }: { draft: PendingNote }) {
  const title = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const focusedDraft = useRef<symbol | null>(null);
  const hasInput = !!(draft.title || draft.content);
  useLayoutEffect(() => {
    if (focusedDraft.current === draft.id) return;
    focusedDraft.current = draft.id;
    title.current?.focus();
  }, [draft.id]);
  function input(field: NewNoteCaret["field"]) {
    const capture = (node: HTMLInputElement | HTMLTextAreaElement, composing?: boolean) => {
      draft.edit({
        [field]: node.value,
        caret: { field, start: node.selectionStart ?? 0, end: node.selectionEnd ?? 0 },
        ...(composing !== undefined && { composing }),
      });
    };
    return {
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => capture(e.currentTarget),
      onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => capture(e.currentTarget),
      onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => capture(e.currentTarget),
      onCompositionStart: () => draft.edit({ composing: true }),
      onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        capture(e.currentTarget, false),
    };
  }
  return (
    <section className="notes-editor">
      {draft.failure ? (
        <div className="notes-error-banner" role="alert">
          <p>{draft.failure}</p>
          {hasInput && !draft.canRetain ? (
            <p>{t("No workspace for local drafts. Copy your text before clearing both fields to go back.")}</p>
          ) : (
            <button className="ui-button ui-button--secondary" type="button"
              disabled={draft.composing || draft.retaining} onClick={() => void draft.goBack()}>
              {draft.retaining ? t("Saving draft…") : hasInput ? t("Keep draft and go back") : t("Back")}
            </button>
          )}
        </div>
      ) : <p className="ui-muted" role="status">{t("Creating a note…")}</p>}
      <div className="notes-title-row">
        <input ref={title} className="notes-title-input" aria-label={t("Note title")}
          placeholder={t("Untitled note")} autoComplete="off" enterKeyHint="next"
          value={draft.title} readOnly={draft.retaining} {...input("title")}
          onKeyDown={event => {
            if (event.key === "Enter" && !isImeComposing(event.nativeEvent, draft.composing)) {
              event.preventDefault();
              body.current?.focus();
            }
          }} />
      </div>
      <textarea ref={body} className="notes-content-input" value={draft.content} readOnly={draft.retaining}
        aria-label={t("Note content")} placeholder={t("Write Markdown…")} autoComplete="off"
        {...input("content")} />
    </section>
  );
}
