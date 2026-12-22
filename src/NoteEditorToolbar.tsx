import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { PageHeaderActions } from "@zicode/studio-sdk";
import { t } from "@zicode/studio-sdk";
import { isImeComposing } from "@zicode/studio-sdk";
import { NoteReferenceButton } from "./NoteReferenceButton";
import { Icon } from "./NotesControls";
import { ICONS, type Note } from "./notesLogic";
import type { NotesStore } from "./notesStore";

export function NoteEditorToolbar({ store, note }: { store: NotesStore; note: Note }) {
  const preview = store(state => state.preview);
  const dirty = store(state => state.dirty);
  const saveDisabled = store(state => state.saveDisabled) || !dirty;
  const saveState = store(state => state.saveState);
  const editorLocked = store(state => state.editorLocked);
  const draftTitle = store(state => state.draftTitle);
  const hasContent = store(state => Boolean(state.draftContent.trim()));
  const [moreOpen, setMoreOpen] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  useEffect(() => {
    if (!moreOpen) return;
    (menuButtons()[0] ?? moreMenuRef.current)?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!moreMenuRef.current?.contains(target) && !moreButtonRef.current?.contains(target)) closeMore();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event)) return;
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
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMore, menuButtons, moreOpen]);

  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  const status = saveState === "saving" ? t("Saving…") : saveState === "failed" ? t("Save failed")
    : dirty ? t("Unsaved changes") : t("Saved");

  return <>
    <PageHeaderActions owner="com.zicode.notes" locked={editorLocked}>
      <div className="notes-editor-toolbar">
        {/* biome-ignore lint/a11y/useSemanticElements: the shell groups related note mode buttons. */}
        <div className="notes-editor-tabs" role="group" aria-label={t("Note view")}>
          <ToolbarButton label={t("Edit")} icon={ICONS.edit} className="notes-edit-tab"
            variant={preview ? "ui-button--ghost" : "ui-button--secondary"}
            ariaPressed={!preview} hint="Ctrl+E" onClick={() => store.getState().setPreview(false)} />
          <ToolbarButton label={t("Preview")} icon={ICONS.preview} className="notes-preview-tab"
            variant={preview ? "ui-button--secondary" : "ui-button--ghost"}
            ariaPressed={preview} hint="Ctrl+E" onClick={() => store.getState().setPreview(true)} />
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the shell groups note action buttons. */}
        <div className="notes-editor-actions" role="group" aria-label={t("Note actions")}>
          <ToolbarButton label={t("Save")} icon={ICONS.save} className="notes-save" variant="ui-button--primary"
            ariaDisabled={saveDisabled} busy={saveState === "saving"} hint="Ctrl+S"
            onClick={() => { if (!saveDisabled) void store.getState().saveEditor(); }} />
          <span className="notes-save-state" data-save-state={saveState} aria-live="polite">{status}</span>
          <ToolbarButton label={t("More actions")} icon={ICONS.more} className="notes-more-btn" variant="ui-button--ghost"
            buttonRef={moreButtonRef} menuId={moreId} ariaExpanded={moreOpen}
            onClick={() => moreOpen ? closeMore(true) : setMoreOpen(true)} />
        </div>
      </div>
    </PageHeaderActions>
    {moreOpen && <div id={moreId} className="notes-more-menu" role="menu" aria-label={t("More actions")} ref={moreMenuRef}
      tabIndex={-1} onKeyDown={event => {
        if (isImeComposing(event.nativeEvent) || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        const items = menuButtons();
        if (!items.length) return;
        event.preventDefault();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const offset = event.key === "ArrowDown" ? 1 : -1;
        items[(current + offset + items.length) % items.length]?.focus({ preventScroll: true });
      }}>
      <ToolbarButton
        label={t("Download Markdown")}
        icon={ICONS.download}
        className="notes-download-note"
        variant="ui-button--ghost"
        hint="Ctrl+Shift+D"
        role="menuitem"
        disabled={!hasContent}
        onClick={() => {
          closeMore(true);
          void store.getState().downloadNote();
        }}
      />
      <ToolbarButton
        label={copiedMarkdown ? t("Copied") : t("Copy Markdown")}
        icon={ICONS.copy}
        className="notes-copy-note"
        variant="ui-button--ghost"
        hint="Ctrl+Shift+C"
        role="menuitem"
        disabled={!hasContent}
        onClick={() => {
          closeMore(true);
          void store.getState().copyNote();
          setCopiedMarkdown(true);
          if (copyTimer.current) clearTimeout(copyTimer.current);
          copyTimer.current = setTimeout(() => setCopiedMarkdown(false), 2000);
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
        disabled={!hasContent}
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
