import { type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { PageHeaderActions } from "@zicode/studio-sdk";
import { t } from "@zicode/studio-sdk";
import { isImeComposing } from "@zicode/studio-sdk";
import { NoteReferenceButton } from "./NoteReferenceButton";
import { canExportNote } from "./note-transfer";
import { positionNoteMenu } from "./position-note-menu";
import { Icon } from "./NotesControls";
import { ICONS, type Note } from "./notesLogic";
import type { NotesStore } from "./notesStore";

function focusMenuItem(item: HTMLElement | null) {
  item?.focus({ preventScroll: true });
  item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

export function NoteEditorToolbar({ store, note, editorId, writing, setWriting }: {
  store: NotesStore; note: Note; editorId: string; writing: boolean; setWriting(value: boolean): void;
}) {
  const preview = store(state => state.preview);
  const pendingTag = store(state => !!state.pendingTag);
  const invalidTag = store(state => !!state.pendingTag?.invalid);
  const dirty = store(state => state.dirty) || pendingTag;
  const saveDisabled = (store(state => state.saveDisabled) && !pendingTag) || !dirty || invalidTag;
  const savedState = store(state => state.saveState);
  const saveState = pendingTag && (savedState === "idle" || savedState === "saved") ? "dirty" : savedState;
  const editorLocked = store(state => state.editorLocked);
  const draftTitle = store(state => state.draftTitle);
  const canExport = store(canExportNote);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  const closeMore = useCallback((restoreFocus = false) => {
    setMoreOpen(false);
    if (restoreFocus) moreButtonRef.current?.focus({ preventScroll: true });
  }, []);
  const menuButtons = useCallback(() => Array.from(
    moreMenuRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [],
  ), []);

  useLayoutEffect(() => {
    if (moreOpen && moreButtonRef.current && moreMenuRef.current)
      return positionNoteMenu(moreButtonRef.current, moreMenuRef.current);
  }, [moreOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    focusMenuItem(menuButtons()[0] ?? moreMenuRef.current);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!moreMenuRef.current?.contains(target) && !moreButtonRef.current?.contains(target)) closeMore();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposing(event)) return;
      const target = event.target === document ? document.activeElement : event.target;
      if (!(target instanceof Node) ||
          (!moreMenuRef.current?.contains(target) && !moreButtonRef.current?.contains(target))) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeMore(true);
        return;
      }
      if (event.key !== "Tab") return;
      const [first, ...others] = menuButtons();
      if (!first) { closeMore(true); return; }
      const last = others.at(-1) ?? first;
      const active = document.activeElement;
      if (!moreMenuRef.current?.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        focusMenuItem(event.shiftKey ? last : first);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMore, menuButtons, moreOpen]);

  const status = saveState === "saving" ? t("Saving…") : saveState === "failed" ? t("Save failed")
    : dirty ? t("Unsaved changes") : t("Saved");

  return <>
    <PageHeaderActions owner="com.zicode.notes" locked={editorLocked}>
      <fieldset className="notes-editor-toolbar" aria-controls={editorId} aria-label={t("Note toolbar")}>
        <fieldset className="notes-editor-tabs" aria-label={t("Note view")}>
          <ToolbarButton label={t("Visual")} icon={ICONS.edit} className="notes-writing-tab"
            variant={writing && !preview ? "ui-button--secondary" : "ui-button--ghost"}
            ariaPressed={writing && !preview} onClick={() => setWriting(true)} />
          <ToolbarButton label={t("Source code")} title={t("Markdown source")} icon={'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 4 1 8l4 4M11 4l4 4-4 4M9 2 7 14" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'} className="notes-edit-tab"
            variant={preview || writing ? "ui-button--ghost" : "ui-button--secondary"}
            ariaPressed={!preview && !writing} hint="Ctrl+E" onClick={() => setWriting(false)} />
          <ToolbarButton label={t("Preview")} icon={ICONS.preview} className="notes-preview-tab"
            variant={preview ? "ui-button--secondary" : "ui-button--ghost"}
            ariaPressed={preview} hint="Ctrl+E" onClick={() => store.getState().setPreview(true)} />
        </fieldset>
        <fieldset className="notes-editor-actions" aria-label={t("Note actions")}>
          <span className="notes-save-state" data-save-state={saveState} aria-live="polite">{status}</span>
          <ToolbarButton label={t("Save")} icon={ICONS.save} className="notes-save" variant="ui-button--primary"
            ariaDisabled={saveDisabled} busy={saveState === "saving"} hint="Ctrl+S"
            onClick={() => {
              if (!saveDisabled && store.getState().pendingTag?.commit() !== false) void store.getState().saveEditor();
            }} />
          <ToolbarButton label={t("More actions")} icon={ICONS.more} className="notes-more-btn" variant="ui-button--ghost"
            buttonRef={moreButtonRef} menuId={moreId} ariaExpanded={moreOpen}
            onClick={() => moreOpen ? closeMore(true) : setMoreOpen(true)} />
        </fieldset>
      </fieldset>
    </PageHeaderActions>
    {moreOpen && <div id={moreId} className="notes-more-menu" role="menu" aria-label={t("More actions")} ref={moreMenuRef}
      tabIndex={-1} onKeyDown={event => {
        if (isImeComposing(event.nativeEvent) || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        const items = menuButtons();
        if (!items.length) return;
        event.preventDefault();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const offset = event.key === "ArrowDown" ? 1 : -1;
        focusMenuItem(items[(current + offset + items.length) % items.length]);
      }}>
      <ToolbarButton
        label={t("Download Markdown")}
        icon={ICONS.download}
        className="notes-download-note"
        variant="ui-button--ghost"
        hint="Ctrl+Shift+D"
        role="menuitem"
        disabled={!canExport}
        onClick={() => {
          closeMore(true);
          void store.getState().downloadNote();
        }}
      />
      <ToolbarButton
        label={t("Copy Markdown")}
        icon={ICONS.copy}
        className="notes-copy-note"
        variant="ui-button--ghost"
        hint="Ctrl+Shift+C"
        role="menuitem"
        disabled={!canExport}
        onClick={() => {
          closeMore(true);
          void store.getState().copyNote();
        }}
      />
      <NoteReferenceButton key={`${note.notebookId}/${note.id}`} note={note} title={draftTitle} role="menuitem"
        onError={(error) => store.setState({ error })} />
      <ToolbarButton
        label={t("Duplicate note")}
        icon={ICONS.duplicate}
        className="notes-duplicate-note"
        variant="ui-button--ghost"
        hint="Ctrl+D"
        role="menuitem"
        disabled={!canExport}
        onClick={() => {
          closeMore(true);
          void store.getState().duplicateNote();
        }}
      />

    </div>}
  </>;
}

export function ToolbarButton({
  label,
  icon,
  className,
  variant,
  disabled,
  ariaPressed,
  ariaDisabled,
  ariaExpanded,
  buttonRef,
  menuId,
  busy,
  hint,
  role,
  title,
  onClick,
}: {
  label: string;
  icon: string;
  className: string;
  variant: string;
  disabled?: boolean;
  ariaPressed?: boolean;
  ariaDisabled?: boolean;
  ariaExpanded?: boolean;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  menuId?: string;
  busy?: boolean;
  hint?: string;
  role?: string;
  title?: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      role={role}
      ref={buttonRef}
      aria-haspopup={menuId ? "menu" : undefined}
      aria-controls={ariaExpanded ? menuId : undefined}
      aria-expanded={ariaExpanded}
      className={`ui-button ${variant} ${className}`.trim()}
      disabled={disabled}
      aria-pressed={ariaPressed}
      aria-disabled={ariaDisabled}
      aria-busy={busy}
      aria-label={hint ? `${label} (${hint})` : label}
      title={title ?? (hint ? `${label} (${hint})` : label)}
      onClick={onClick}
    >
      <Icon svg={icon} />
      <span className="notes-btn-label">{label}</span>
    </button>
  );
}
