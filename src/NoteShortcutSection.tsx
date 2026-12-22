import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { isImeComposing } from "@zicode/studio-sdk";
import { NavSection } from "./NavSection";
import { Icon } from "./NotesControls";
import type { NotesStore } from "./notesStore";

type ShortcutList = "recent" | "pinned";

const refreshIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 7a5 5 0 1 0-.8 3.9M13 3v4H9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const unpinIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M9 3l4 4-2 2M6 7l-2 3 2 2 2-2m-2 2-3 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function NoteShortcutSection({ store, hasRows, summaryRef, children }: {
  store: NotesStore;
  hasRows: boolean;
  summaryRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const loading = store(state => state.shortcutsLoading);
  const error = store(state => state.shortcutsError);
  const storageError = store(state => state.shortcutsStorageError);
  const older = store(state => state.olderShortcutsAvailable);
  const hasRecent = store(state => state.recentNoteIds.length > 0);
  const hasPinned = store(state => state.pinnedReferences.length > 0);
  const [recovering, setRecovering] = useState(false);
  const [report, setReport] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<ShortcutList | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const clearTrigger = useRef<HTMLButtonElement>(null);
  const busy = loading || recovering;

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel || !pending) return;
    if (typeof panel.showModal === "function") panel.showModal();
    else panel.setAttribute("open", "");
    cancel.current?.focus({ preventScroll: true });
    return () => {
      if (panel.open && typeof panel.close === "function") panel.close();
    };
  }, [pending]);

  function closeConfirmation(committing: boolean) {
    if (dialog.current?.open && typeof dialog.current.close === "function") dialog.current.close();
    setPending(null);
    (committing ? summaryRef.current : clearTrigger.current)?.focus({ preventScroll: true });
  }

  function askToClear(list: ShortcutList, button: HTMLButtonElement) {
    if (busy) return;
    clearTrigger.current = button;
    setPending(list);
  }

  async function refresh() {
    if (busy) return;
    setReport(false);
    setMessage("");
    await store.getState().refreshShortcuts();
    const state = store.getState();
    if (state.shortcutsError || state.shortcutsStorageError) setMessage(t("Could not refresh all note shortcuts."));
  }

  const refreshLabel = t("Refresh shortcuts");
  const unpinLabel = t("Unpin all notes");
  const confirmedLabel = pending === "recent" ? t("Clear recent list") : unpinLabel;
  return <>
    <NavSection title={t("Quick access")} store={store} rememberAs="quick-access" titleRef={summaryRef}
      actions={<>
        <button type="button" className="ui-icon-button ui-icon-button--sm ui-icon-button--ghost"
          title={message || refreshLabel} aria-label={refreshLabel} aria-disabled={busy || undefined}
          data-refresh-failed={Boolean(message) || undefined}
          onClick={() => void refresh()}><Icon svg={refreshIcon} /></button>
        {hasPinned && <button type="button" className="ui-icon-button ui-icon-button--sm ui-icon-button--ghost"
          title={unpinLabel} aria-label={unpinLabel} aria-disabled={busy || undefined}
          onClick={event => askToClear("pinned", event.currentTarget)}><Icon svg={unpinIcon} /></button>}
      </>}>
      {!hasRows && loading && <p className="notes-shortcut-status" role="status">{t("Loading note shortcuts…")}</p>}
      {!hasRows && !loading && !error && !storageError && <p className="notes-shortcut-status">{t("No note shortcuts yet.")}</p>}
      {message && <p className="notes-shortcut-status" role="status">{message}</p>}
      {report && error && <p className="notes-shortcut-status" role="alert">{error}</p>}
      {storageError && storageError !== error && <p className="notes-shortcut-status" role="alert">{storageError}</p>}
      {children}
      {older && <button type="button" className="notes-nav-button" aria-disabled={busy || undefined}
        onClick={async () => {
          if (busy) return;
          setReport(true);
          setRecovering(true);
          try { await store.getState().importOlderShortcuts(); }
          finally { setRecovering(false); }
        }}>{recovering ? t("Recovering older shortcuts…") : t("Recover older shortcuts")}</button>}
      {hasRecent && <button type="button" className="notes-nav-button" aria-disabled={busy || undefined}
        onClick={event => askToClear("recent", event.currentTarget)}>{t("Clear recent note shortcuts") + "…"}</button>}
    </NavSection>
    {pending && <dialog ref={dialog} className="notes-shortcut-confirm ui-card" aria-label={confirmedLabel}
      onCancel={event => { event.preventDefault(); closeConfirmation(false); }}
      onKeyDown={event => {
        if (event.key !== "Escape" || isImeComposing(event.nativeEvent)) return;
        event.preventDefault();
        event.stopPropagation();
        closeConfirmation(false);
      }}>
      <p className="notes-shortcut-status">{pending === "recent" ? t("Clear the recent list? Your notes stay in their notebooks.")
        : t("Remove all pins? Your notes stay in their notebooks.")}</p>
      <div className="ui-toolbar">
        <button ref={cancel} type="button" className="ui-button ui-button--secondary ui-button--sm"
          onClick={() => closeConfirmation(false)}>{t("Cancel")}</button>
        <button type="button" className="ui-button ui-button--sm" aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            closeConfirmation(true);
            void store.getState().clearShortcuts(pending);
          }}>{confirmedLabel}</button>
      </div>
    </dialog>}
  </>;
}
