import { isImeComposing, t } from "@zicode/studio-sdk";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./NotesControls";
import { nextTagError } from "./note-tags";
import { allTagSuggestions, ICONS, TAG_ICON_FALLBACK, tagIcon } from "./notesLogic";
import type { NotesStore } from "./notesStore";

export function TagEditor({
  store,
  tags,
  onChange,
}: {
  store: NotesStore;
  tags: string[];
  onChange(tags: string[]): void;
}) {
  const snapshotTags = store((state) => state.snapshot.tags);
  const suggestionsId = useId();
  const hintId = useId();
  const [input, setInput] = useState("");
  const [literal, setLiteral] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const composingRef = useRef(false);
  const pool = allTagSuggestions(snapshotTags).filter(
    (name) => !tags.includes(name) && (!input.trim() || name.toLowerCase().includes(input.trim().toLowerCase())),
  );
  // Only hand-typed tags use # as shorthand. A suggestion is an existing name.
  const candidate = literal ? input : input.trim().replace(/^#/, "").trim();
  const error = nextTagError(tags, candidate);
  if (
    candidate &&
    pool.length === 0 &&
    !tags.includes(candidate) &&
    !pool.includes(candidate)
  ) {
    pool.unshift(candidate);
  }
  const visiblePool = pool.slice(0, 16);
  const suggesting = !error && showSuggestions && visiblePool.length > 0;
  const reset = useCallback(() => {
    setInput("");
    setLiteral(false);
    setShowSuggestions(false);
    setActiveIndex(-1);
  }, []);
  const addTag = useCallback((suggestion?: string) => {
    const name = suggestion ?? candidate;
    if (nextTagError(tags, name)) {
      if (suggestion !== undefined) {
        setInput(suggestion);
        setLiteral(true);
      }
      setActiveIndex(-1);
      setShowSuggestions(false);
      return;
    }
    if (name && !tags.includes(name)) onChange([...tags, name]);
    reset();
  }, [candidate, tags, onChange, reset]);
  const hadError = useRef(false);
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(error);
    const state = store.getState();
    if (hadError.current && !error && state.mode === "library" && state.dirty) state.scheduleAutosave();
    hadError.current = !!error;
  }, [error, store]);
  // A save or a navigation shortcut may run before blur. Keep the partial text
  // local until confirmation, without autosaving a half-typed suggestion.
  useLayoutEffect(() => {
    if (!input.trim() || store.getState().mode !== "library") return;
    const pendingTag = {
      invalid: !!error,
      commit() {
        if (composingRef.current || error) return false;
        addTag();
        return true;
      },
    };
    store.setState({ pendingTag });
    return () => {
      if (store.getState().pendingTag === pendingTag) store.setState({ pendingTag: null });
    };
  }, [store, input, error, addTag]);
  return <>
    {error && <div className="notes-error-banner" id={hintId} role="alert">{error}</div>}
    <div className="notes-tag-editor">
      <span className="notes-tag-input-icon">{TAG_ICON_FALLBACK}</span>
      <div className="notes-tag-chips">
        {tags.map((tag) => (
          <span key={tag} className="notes-tag-chip" data-tag-chip={tag}>
            <span className="notes-tag-chip-icon">{tagIcon(tag)}</span>
            <span className="notes-tag-chip-name" translate="no">{tag}</span>
            <button
              type="button"
              className="notes-tag-chip-remove"
              title={t("Remove tag")}
              aria-label={`${t("Remove tag")} ${tag}`}
              onClick={() => onChange(tags.filter((entry) => entry !== tag))}
            >
              <Icon svg={ICONS.close} />
            </button>
          </span>
        ))}
      </div>
      {tags.length > 0 ? (
        <button
          type="button"
          className="notes-tag-clear-all"
          title={t("Clear all")}
          aria-label={t("Clear all")}
          onClick={() => onChange([])}
        >
          {t("Clear all")}
        </button>
      ) : null}
      <input
        ref={inputRef}
        className="notes-tag-input"
        placeholder={t("Add tag")}
        aria-label={t("Add tag")}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggesting}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? hintId : undefined}
        aria-controls={suggestionsId}
        aria-activedescendant={
          activeIndex >= 0 ? `${suggestionsId}-option-${activeIndex}` : undefined
        }
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={input}
        onFocus={() => setShowSuggestions(true)}
        onChange={(event) => {
          setInput(event.target.value);
          setLiteral(false);
          setShowSuggestions(true);
          setActiveIndex(-1);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={(event) => {
          if (isImeComposing(event.nativeEvent, composingRef.current)) return;
          if (error && (event.key === "ArrowDown" || event.key === "ArrowUp")) return;
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            if (activeIndex >= 0 && visiblePool[activeIndex]) {
              addTag(visiblePool[activeIndex]);
            } else if (input.trim()) {
              addTag();
            }
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (visiblePool.length === 0) return;
            setShowSuggestions(true);
            setActiveIndex((current) => {
              if (current < 0) return event.key === "ArrowDown" ? 0 : visiblePool.length - 1;
              const step = event.key === "ArrowDown" ? 1 : -1;
              return (current + step + visiblePool.length) % visiblePool.length;
            });
          } else if (event.key === "Backspace" && !input && tags.length) {
            onChange(tags.slice(0, -1));
          } else if (event.key === "Escape") {
            event.preventDefault();
            reset();
          }
        }}
        onBlur={() => {
          // Commit the typed tag synchronously so a concurrent action (such as
          // clicking Save) sees it; otherwise the delayed commit would land
          // after the save and lose the tag.
          if (input.trim() && !composingRef.current) {
            addTag();
          } else {
            window.setTimeout(() => setShowSuggestions(false), 120);
          }
        }}
      />
      {suggesting ? (
        <div id={suggestionsId} className="notes-tag-suggestions" role="listbox" aria-label={t("Add tag")}>
          {visiblePool.map((name, index) => (
            <button
              key={name}
              type="button"
              className="notes-tag-suggestion"
              role="option"
              id={`${suggestionsId}-option-${index}`}
              aria-selected={index === activeIndex}
              onPointerDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => {
                addTag(name);
                inputRef.current?.focus();
              }}
            >
              <span className="notes-tag-chip-icon">{tagIcon(name)}</span>
              <span>{name}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  </>;
}
