import { t } from "@zicode/studio-sdk";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { positionEmojiPicker } from "./position-emoji-picker";
import { DEFAULT_NOTE_ICON, EMOJI_GROUPS } from "./notesLogic";
import { iconIssue } from "./note-text";

export function IconWarning({ id, value }: { id: string; value: string }) {
  const issue = iconIssue(value);
  return issue ? <div className="notes-error-banner" id={`${id}-hint`} role="alert">{issue}</div> : null;
}

export function NoteIconInput({
  id, value, onChange, notebook, hidden, onCompositionStart, onCompositionEnd,
}: {
  id: string;
  value: string;
  onChange(value: string): void;
  notebook?: boolean;
  hidden?: boolean;
  onCompositionStart?(): void;
  onCompositionEnd?(): void;
}) {
  const label = t("Choose an icon");
  const invalid = !!iconIssue(value);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLInputElement | null>(null);
  const restoringFocusRef = useRef(false);
  // The old editor stays mounted during creation, but its portal must close.
  useLayoutEffect(() => {
    if (hidden) setOpen(false);
  }, [hidden]);
  const closeAndFocus = useCallback(() => {
    setOpen(false);
    restoringFocusRef.current = true;
    triggerRef.current?.focus({ preventScroll: true });
    restoringFocusRef.current = false;
  }, []);
  useLayoutEffect(() => {
    if (open && triggerRef.current && containerRef.current)
      return positionEmojiPicker(triggerRef.current, containerRef.current);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const picker = containerRef.current;
      const anchor = triggerRef.current;
      if (
        picker &&
        !picker.contains(event.target as Node) &&
        !anchor?.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeAndFocus();
        return;
      }
      if (event.key !== "Tab") return;
      const picker = containerRef.current;
      if (!picker) return;
      const focusables = Array.from(
        picker.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])'),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !picker.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !picker.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, closeAndFocus]);
  const emojis = EMOJI_GROUPS[category]?.[1] ?? [];
  useEffect(() => {
    if (!open) return;
    gridRef.current
      ?.querySelectorAll<HTMLButtonElement>(".notes-emoji-cell")[activeIndex]
      ?.focus();
  }, [open, activeIndex]);
  const onGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (emojis.length === 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % emojis.length);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + emojis.length) % emojis.length);
    }
  };
  return (
    <div className="notes-icon-box">
      <input
        id={id}
        ref={triggerRef}
        className={notebook ? "notes-field-input" : "notes-icon-input"}
        value={value}
        placeholder={notebook ? undefined : DEFAULT_NOTE_ICON}
        aria-label={t("Icon")}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-hint` : undefined}
        title={label}
        role="combobox"
        aria-haspopup="dialog"
        aria-controls={open ? `${id}-picker` : undefined}
        aria-expanded={open}
        onChange={event => onChange(event.target.value)}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        onKeyDown={event => {
          if (!open && event.key === "ArrowDown" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        onFocus={() => {
          if (!restoringFocusRef.current) setOpen(true);
        }}
        onClick={() => setOpen(true)}
      />
      {open ? createPortal(
        <div ref={containerRef} id={`${id}-picker`} className="notes-emoji-picker" role="dialog" aria-label={label}>
          <div className="notes-emoji-tabs">
            {EMOJI_GROUPS.map(([name], index) => (
              <button
                key={name}
                type="button"
                className={`notes-emoji-tab${index === category ? " active" : ""}`}
                onClick={() => {
                  setCategory(index);
                  setActiveIndex(0);
                  requestAnimationFrame(() => {
                    gridRef.current
                      ?.querySelector<HTMLButtonElement>(".notes-emoji-cell")
                      ?.focus();
                  });
                }}
              >
                {t(name)}
              </button>
            ))}
          </div>
          <div
            ref={gridRef}
            className="notes-emoji-grid"
            role="listbox"
            aria-label={label}
            onKeyDown={onGridKeyDown}
          >
            {emojis.map((emoji, index) => (
              <button
                key={emoji}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`notes-emoji-cell${index === activeIndex ? " active" : ""}`}
                tabIndex={index === activeIndex ? 0 : -1}
                onClick={() => {
                  onChange(emoji);
                  closeAndFocus();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
