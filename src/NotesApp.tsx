import { NotesSyncTab } from "@zicode/studio-sdk";
import { NoteTagTree } from "./NoteTagTree";
import { NoteFormatOverflow } from "./NoteFormatOverflow";
import { NoteEditorToolbar, ToolbarButton } from "./NoteEditorToolbar";
import { isTreeItemVisible } from "./tree-navigation";
import { notebookSubtreeIds } from "./notebook-tree";
import { isMissingNoteError } from "./note-reference";
import { NoteTitleLimitError, titleLimitMessage, titleTooLong } from "./note-text";
import { CaptureForm } from "./CaptureForm";
import { NoteDraftRecovery } from "./NoteDraftRecovery";
import { NotePreview } from "./NotePreview";
import { PendingNoteEditor } from "./PendingNoteEditor";
import { restoreNewNoteFocus } from "./new-note";
import { noteHtmlToMarkdown } from "./note-html-paste";
import { colorMarkdownSelection } from "./note-markdown-color";
import { applyMarkdownTextareaEdit, insertMarkdownBlock } from "@zicode/studio-sdk";
import { NoteRelationshipStatus } from "./NoteRelationshipStatus";
import { NavSection } from "./NavSection";
import { NoteQuickAccess } from "./NoteQuickAccess";
import { NoteSourceDetails } from "./NoteSourceDetails";
import { NoteTreeItem } from "./NoteTreeItem";
import { HighlightedText, Icon, PinButton } from "./NotesControls";
import { NoteWorkflowActions } from "./NoteWorkflowActions";
import { referenceKey } from "./shortcut-repository";
import { TrashView } from "./TrashView";

export { markUnresolvedWikilinks, wikilinkMarkdown } from "./note-links";

import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { FirstRunGuide } from "@zicode/studio-sdk";
import { getLocale, t } from "@zicode/studio-sdk";
import { isImeComposing } from "@zicode/studio-sdk";
import {
  csvToMarkdownTable,
  insertMarkdownLinePrefix,
  insertMarkdownLink,
  insertMarkdownTable,
  type MarkdownEdit,
  replaceSelection,
  wrapMarkdownCodeBlock,
  wrapMarkdownSelection,
} from "@zicode/studio-sdk";
import { Select } from "@zicode/studio-sdk";
import { NotesImportPreview, NoteTransferActions } from "./NoteTransferActions";
import {
  allTagSuggestions,
  buildChildrenByParent,
  DEFAULT_NOTE_ICON,
  DEFAULT_NOTEBOOK_ICON,
  EMOJI_GROUPS,
  estimateReadingMinutes,
  formatDate,
  formatRelativeTime,
  ICONS,
  type Note,
  type Notebook,
  stripMarkdown,
  TAG_ICON_FALLBACK,
  tagIcon,
} from "./notesLogic";
import type { NotesStore } from "./notesStore";

export function NotesNav({ store }: { store: NotesStore }) {
  const reviewing = store(state => !!state.externalImport || !!state.pendingNote);
  const query = store((state) => state.query);
  const setQuery = store((state) => state.setQuery);
  const selectMode = store((state) => state.selectMode);
  const selectedNoteIds = store((state) => state.selectedNoteIds);
  const snapshot = store((state) => state.snapshot);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchDeleteArmed, setBatchDeleteArmed] = useState(false);
  const batchArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const sidebar = nav?.closest<HTMLElement>("#sidebar");
    if (!nav || !sidebar) return;
    const resumeNoteNavigation = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof HTMLElement) || event.relatedTarget.id !== "sidebar-toggle") return;
      if (!sidebar.ownerDocument.querySelector("#sidebar-overlay.visible")) return;
      // The drawer is now open. Resume at the active note when its notebook still shows it.
      const activeNote = nav.querySelector<HTMLElement>(".notes-tree-note.active");
      if (activeNote && isTreeItemVisible(activeNote)) activeNote.focus();
    };
    sidebar.addEventListener("focus", resumeNoteNavigation);
    return () => sidebar.removeEventListener("focus", resumeNoteNavigation);
  }, []);

  const armBatchDelete = () => {
    if (!batchDeleteArmed) {
      setBatchDeleteArmed(true);
      if (batchArmTimer.current) clearTimeout(batchArmTimer.current);
      batchArmTimer.current = setTimeout(() => setBatchDeleteArmed(false), 3000);
      return;
    }
    if (batchArmTimer.current) clearTimeout(batchArmTimer.current);
    setBatchDeleteArmed(false);
    void store.getState().deleteSelectedNotes();
  };
  const treeItems = ".notes-notebook-summary, .notes-tree-note, .notes-tag-branch > summary, .notes-tag-branch li > button";
  const handleNavKeydown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.matches(".notes-tag-branch > summary") && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const branch = target.closest("details");
      if (branch) branch.open = event.key === "ArrowRight";
      return;
    }
    if (
      target.matches(".notes-notebook-summary") &&
      (event.key === "ArrowRight" || event.key === "ArrowLeft")
    ) {
      const branch = target.closest(".notes-notebook-branch");
      const notebookId = (branch as HTMLElement | null)?.dataset.notebookId;
      if (branch && notebookId) {
        event.preventDefault();
        store
          .getState()
          .toggleNotebookExpanded(notebookId, event.key === "ArrowRight");
      }
      return;
    }
    if (
      (event.key === "Home" || event.key === "End") &&
      target.matches(treeItems)
    ) {
      event.preventDefault();
      const items = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>(treeItems),
      ).filter(isTreeItemVisible);
      if (items.length === 0) return;
      (event.key === "Home" ? items[0] : items[items.length - 1])?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!target.matches(treeItems)) return;
    event.preventDefault();
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(treeItems),
    ).filter(isTreeItemVisible);
    const index = items.indexOf(target);
    if (index === -1) return;
    const next = items[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) next.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow-key navigation container for the tree; items remain individually keyboard-activatable
    <div className="notes-nav" ref={navRef} inert={reviewing} onKeyDown={handleNavKeydown}>
      <div className="notes-search-wrap">
        <input
          type="search"
          enterKeyHint="search"
          className="notes-search-input"
          placeholder={t("Search notes")}
          aria-label={t("Search notes")}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.preventDefault();
              setQuery("");
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="notes-search-clear"
            aria-label={t("Clear search")}
            title={t("Clear search")}
            onClick={() => setQuery("")}
          >
            ×
          </button>
        ) : null}
      </div>
      {selectMode && selectedNoteIds.length > 0 ? (
        batchOpen ? (
          <div className="notes-batch-move">
            <strong>{t("Move to notebook")}</strong>
            {snapshot.notebooks.map((notebook) => (
              <button
                key={notebook.id}
                type="button"
                className="notes-batch-move-item"
                onClick={() => {
                  setBatchOpen(false);
                  void store.getState().moveSelectedNotes(notebook.id);
                }}
              >
                <span className="notes-nav-item-icon">
                  {notebook.icon || DEFAULT_NOTEBOOK_ICON}
                </span>
                <span className="notes-nav-item-label" translate="no">{notebook.title}</span>
              </button>
            ))}
            <button
              type="button"
              className="notes-batch-move-cancel"
              onClick={() => setBatchOpen(false)}
            >
              {t("Cancel")}
            </button>
          </div>
        ) : (
          <div className="notes-batch-bar" role="toolbar" aria-label={t("Move notes")}>
            <span className="notes-batch-count">
              {t("Selected")} {selectedNoteIds.length}
            </span>
            <button
              type="button"
              className="ui-button ui-button--secondary ui-button--sm"
              onClick={() => setBatchOpen(true)}
            >
              {t("Move to…")}
            </button>
            <button
              type="button"
              className={`ui-button ui-button--danger ui-button--sm notes-batch-delete${
                batchDeleteArmed ? " notes-delete-armed" : ""
              }`}
              onClick={armBatchDelete}
            >
              {batchDeleteArmed ? t("Confirm delete selected") : t("Delete selected")}
            </button>
            <button
              type="button"
              className="ui-button ui-button--ghost ui-button--sm"
              onClick={() => store.getState().clearNoteSelection()}
            >
              {t("Cancel")}
            </button>
          </div>
        )
      ) : null}
      <NotebookSection store={store} />
      <NoteQuickAccess store={store} />
      <TagsSection store={store} />
      <NoteWorkflowActions store={store} />
      <DataManagementSection store={store} />
    </div>
  );
}

function NotebookSection({ store }: { store: NotesStore }) {
  const selectMode = store(state => state.selectMode);
  const sortMode = store(state => state.sortMode);
  const snapshot = store((state) => state.snapshot);
  const selectedNotebookId = store((state) => state.selectedNotebookId);
  const sourceOnly = store((state) => state.sourceOnly);
  const selectedTag = store((state) => state.selectedTag);
  const applyFilter = store((state) => state.applyFilter);
  const childrenByParent = buildChildrenByParent(snapshot.notebooks);
  const roots = childrenByParent.get(null) ?? [];
  return (
    <NavSection title={t("Notebooks")} store={store} defaultExpanded actions={<>
      <IconAction className="notes-new-notebook" label={t("New notebook")} icon={ICONS.folderPlus}
        onClick={() => void store.getState().startNewNotebook()} />
      <IconAction className="notes-select-mode" label={t("Select")} pressed={selectMode} icon={ICONS.selectNotes}
        onClick={() => store.getState().toggleSelectMode()} />
      <IconAction className="notes-sort-btn" label={sortMode === "updated" ? t("Sort: recently updated") : t("Sort: title")}
        icon={ICONS.sortNotes} pressed={sortMode === "title"}
        onClick={() => store.getState().setSortMode(sortMode === "updated" ? "title" : "updated")} />
    </>}>
      <button
        type="button"
        className={`notes-nav-button${!selectedNotebookId && !sourceOnly && !selectedTag ? " active" : ""}`}
        aria-pressed={!selectedNotebookId && !sourceOnly && !selectedTag}
        onClick={() => void applyFilter({})}
      >
        {t("All notes")}
      </button>
      {roots.map((notebook) => (
        <NotebookBranch key={notebook.id} store={store} notebook={notebook} childrenByParent={childrenByParent} />
      ))}
    </NavSection>
  );
}

function NotebookBranch({
  store,
  notebook,
  childrenByParent,
}: {
  store: NotesStore;
  notebook: Notebook;
  childrenByParent: Map<string | null, Notebook[]>;
}) {
  const snapshot = store((state) => state.snapshot);
  const selectedNotebookId = store((state) => state.selectedNotebookId);
  const selectedTag = store((state) => state.selectedTag);
  const sourceOnly = store((state) => state.sourceOnly);
  const query = store((state) => state.query);
  const loading = store((state) => state.loading);
  const editingNotebookId = store((state) => state.editingNotebookId);
  const dragTargetId = store((state) => state.dragTargetId);
  const sortMode = store((state) => state.sortMode);
  const notes = snapshot.notes
    .filter((note) => note.notebookId === notebook.id)
    .sort((left, right) =>
      sortMode === "title"
        ? left.title.localeCompare(right.title, undefined, { sensitivity: "base" })
        : String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? "")),
    );
  const children = childrenByParent.get(notebook.id) ?? [];
  const expanded = store((state) =>
    state.expandedNotebookIds.has(notebook.id) ||
    (Boolean(query || selectedTag || sourceOnly) && (notes.length > 0 || children.length > 0)),
  );
  return (
    <details
      className={`notes-notebook-branch${dragTargetId === notebook.id ? " drop-target" : ""}`}
      data-notebook-id={notebook.id}
      open={expanded}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: notebook selection pattern preserved from the vanilla tree */}
      <summary
        draggable
        onDragStart={event => { event.dataTransfer.setData("application/x-zicode-notebook", notebook.id); event.dataTransfer.effectAllowed = "move"; }}
        onDragOver={event => { if (event.dataTransfer.types.includes("application/x-zicode-notebook")) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
        onDrop={event => { event.preventDefault(); event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); store.getState().reorderNotebook(event.dataTransfer.getData("application/x-zicode-notebook"), notebook.id, event.clientY > rect.top + rect.height / 2); }}
        className={`notes-notebook-summary${
          selectedNotebookId === notebook.id && !sourceOnly && !selectedTag ? " active" : ""
        }${dragTargetId === notebook.id ? " drop-target" : ""}`}
        onClick={(event) => {
          event.preventDefault();
          store.getState().toggleNotebookExpanded(notebook.id, !expanded);
          store.getState().selectNotebook(notebook.id);
        }}
      >
        <span className="notes-notebook-icon" aria-hidden="true">
          <span className="notes-notebook-glyph">{notebook.icon || DEFAULT_NOTEBOOK_ICON}</span>
          <span className="notes-notebook-folder-badge">{expanded ? "📂" : "📁"}</span>
        </span>
        <span className="notes-notebook-title" title={notebook.title} translate="no">
          {notebook.title}
        </span>
        <NotebookActions store={store} notebook={notebook} />
      </summary>
      {editingNotebookId === notebook.id ? <NotebookEditForm store={store} notebook={notebook} /> : null}
      <div className="notes-notebook-children">
        {loading && snapshot.notes.length === 0 ? (
          <p className="notes-nav-message">{t("Loading notes…")}</p>
        ) : notes.length === 0 && children.length === 0 ? (
          <p className="notes-nav-message">{t("No notes found")}</p>
        ) : (
          <>
            {notes.map((note) => (
              <NoteTreeItem key={note.id} store={store} note={note} />
            ))}
            {children.map((child) => (
              <NotebookBranch key={child.id} store={store} notebook={child} childrenByParent={childrenByParent} />
            ))}
          </>
        )}
      </div>
    </details>
  );
}

function NotebookActions({ store, notebook }: { store: NotesStore; notebook: Notebook }) {
  const isolated = store(state => state.isolated);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  // A container query may hide the focused button as the sidebar changes width.
  function retainRowFocus(event: React.FocusEvent<HTMLElement>) {
    const more = trigger.current;
    if (event.relatedTarget || !more || event.target.getClientRects().length) return;
    const fallback = more.getClientRects().length ? more : more.closest("summary");
    if (fallback?.getClientRects().length) fallback.focus({ preventScroll: true });
  }
  function dismiss(event: React.KeyboardEvent) {
    if (!open || event.key !== "Escape" || !trigger.current?.getClientRects().length) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current.focus();
  }
  return (
    <>
      <button
        type="button" ref={trigger} className="notes-icon-action notes-notebook-more"
        aria-label={t("Notebook actions")} title={t("Notebook actions")}
        aria-expanded={open} aria-controls={id} onKeyDown={dismiss} onBlur={retainRowFocus}
        onClick={event => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(value => !value);
        }}
      >
        <Icon svg={ICONS.more} />
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: group of notebook buttons inside a summary */}
      <span id={id} className="notes-notebook-actions" role="group" aria-label={t("Notebook actions")}
        data-expanded={open || undefined} onKeyDown={dismiss} onBlur={retainRowFocus}>
        <IconAction
          label={t("New note in this notebook")}
          icon={ICONS.plus}
          className="notes-notebook-new-note"
          onClick={() => void store.getState().newNote(notebook.id)}
        />
        <IconAction
          label={t("New sub-notebook")}
          icon={ICONS.folderPlus}
          className="notes-notebook-new-sub"
          onClick={() => void store.getState().startNewNotebook(notebook.id)}
        />
        {!isolated && <IconAction
          label={t("Capture URL into this notebook")}
          icon={ICONS.globe}
          className="notes-notebook-capture"
          onClick={() => void store.getState().startCapture(notebook.id)}
        />}
        <IconAction
          label={t("Edit notebook")}
          icon={ICONS.pencil}
          className="notes-notebook-edit"
          onClick={() =>
            store.getState().setEditingNotebook(
              store.getState().editingNotebookId === notebook.id ? null : notebook.id,
            )
          }
        />
        <IconAction
          label={t("Delete notebook")}
          icon={ICONS.trash}
          className="notes-notebook-delete"
          onClick={() => void store.getState().deleteNotebook(notebook.id)}
        />
      </span>
    </>
  );
}

function IconAction({
  label,
  icon,
  className,
  pressed,
  onClick,
}: {
  label: string;
  icon: string;
  className: string;
  pressed?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className={`notes-icon-action ${className}`.trim()}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
    >
      <Icon svg={icon} />
    </button>
  );
}

function NotebookEditForm({ store, notebook }: { store: NotesStore; notebook: Notebook }) {
  const [title, setTitle] = useState(notebook.title);
  const [icon, setIcon] = useState(notebook.icon || DEFAULT_NOTEBOOK_ICON);
  const [parentId, setParentId] = useState(notebook.parentId ?? "");
  const [error, setError] = useState<string | null>(null);
  const snapshot = store((state) => state.snapshot);
  const loading = store((state) => state.loading);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftRevision = useRef(0);
  const edit = (setValue: (value: string) => void, value: string) => {
    draftRevision.current += 1;
    setValue(value);
  };
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const subtree = notebookSubtreeIds(snapshot.notebooks, notebook.id);
  const parentOptions = [
    { value: "", label: t("Top level") },
    ...snapshot.notebooks
      .filter((candidate) => !subtree.has(candidate.id))
      .map((candidate) => ({ value: candidate.id, label: candidate.title })),
  ];
  return (
    <form
      className="notes-notebook-edit-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const form = event.currentTarget;
        const revision = draftRevision.current;
        try {
          await store.getState().updateNotebook(
            notebook.id,
            title,
            icon,
            parentId || null,
            () => form.isConnected && draftRevision.current === revision,
          );
        } catch (updateError) {
          setError(updateError instanceof Error ? updateError.message : String(updateError));
        }
      }}
    >
      <label htmlFor="notes-edit-icon">
        <span>{t("Icon")}</span>
        <div className="notes-icon-box">
          <EmojiPicker
            onPick={(value) => edit(setIcon, value)}
            label={t("Choose an icon")}
            trigger={
              <input
                id="notes-edit-icon"
                className="notes-field-input"
                maxLength={8}
                title={t("Choose an icon")}
                value={icon}
                onChange={(event) => edit(setIcon, event.target.value)}
              />
            }
          />
        </div>
      </label>
      <label className="notes-field">
        <span>{t("Notebook name")}</span>
        <input
          className="notes-field-input"
          ref={inputRef}
          required
          value={title}
          onChange={(event) => edit(setTitle, event.target.value)}
        />
      </label>
      <div className="notes-field">
        <span>{t("Parent notebook")}</span>
        <Select
          id="notes-edit-parent-notebook"
          value={parentId}
          label={t("Parent notebook")}
          options={parentOptions}
          onChange={(value) => edit(setParentId, value)}
        />
      </div>
      {error ? <p className="notes-form-error">{error}</p> : null}
      <div className="notes-form-actions">
        <button
          type="button"
          className="ui-button ui-button--secondary"
          onClick={() => store.getState().setEditingNotebook(null)}
        >
          {t("Cancel")}
        </button>
        <button
          type="submit"
          className="ui-button ui-button--primary"
          disabled={loading}
          aria-busy={loading}
        >
          {t("Save notebook")}
        </button>
      </div>
    </form>
  );
}

function EmojiPicker({
  onPick,
  label,
  trigger,
}: {
  onPick(emoji: string): void;
  label: string;
  trigger: React.ReactElement<{
    onFocus?: (event: React.FocusEvent<HTMLElement>) => void;
    onClick?: (event: React.MouseEvent<HTMLElement>) => void;
    "aria-haspopup"?: string;
    "aria-expanded"?: boolean;
  }>;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const restoringFocusRef = useRef(false);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const picker = containerRef.current;
      const anchor = picker?.closest(".notes-icon-box");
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
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const picker = containerRef.current;
      if (!picker) return;
      const focusables = Array.from(
        picker.querySelectorAll<HTMLElement>("button:not([disabled])"),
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
      restoringFocusRef.current = true;
      triggerRef.current?.focus();
      window.setTimeout(() => {
        restoringFocusRef.current = false;
      }, 0);
    };
  }, [open]);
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
    <>
      {cloneElement(trigger, {
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        onFocus: (event: React.FocusEvent<HTMLElement>) => {
          triggerRef.current = event.currentTarget;
          if (!restoringFocusRef.current) setOpen(true);
        },
        onClick: (event: React.MouseEvent<HTMLElement>) => {
          triggerRef.current = event.currentTarget;
          setOpen(true);
        },
      })}
      {open ? (
        <div ref={containerRef} className="notes-emoji-picker" role="dialog" aria-label={label}>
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
                  onPick(emoji);
                  setOpen(false);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

function TagsSection({ store }: { store: NotesStore }) {
  const selectedTag = store((state) => state.selectedTag);
  const hasTags = store((state) => Boolean((state.snapshot.taggedNotes ?? state.snapshot.tags).length));
  if (!hasTags) return null;
  return (
    <NavSection title={t("Tags")} store={store} defaultExpanded={Boolean(selectedTag)}>
      <NoteTagTree store={store} />
    </NavSection>
  );
}

function DataManagementSection({ store }: { store: NotesStore }) {
  const isolated = store(state => state.isolated);
  const trashCount = store((state) => state.trash.length);
  useEffect(() => {
    void store.getState().loadTrash();
  }, [store]);
  return (
    <NavSection title={t("Data management")} store={store}>
      {!isolated && <NavAction label={t("Notes cloud sync")} onClick={() => void store.getState().openSyncSettings()} />}
      <NoteTransferActions store={store} />

      <NoteDraftRecovery store={store} />
      <NavAction
        label={trashCount > 0 ? `${t("Trash")} (${trashCount})` : t("Trash")}
        onClick={() => void store.getState().openTrash()}
      />
    </NavSection>
  );
}

function NavAction({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button type="button" className="notes-nav-button" onClick={onClick}>
      {label}
    </button>
  );
}

function subscribeNotesLocale(onChange: () => void) {
  window.addEventListener("zicode:locale-changed", onChange);
  return () => window.removeEventListener("zicode:locale-changed", onChange);
}

export function NotesContent({ store }: { store: NotesStore }) {
  useSyncExternalStore(subscribeNotesLocale, getLocale, getLocale);
  const recoveryError = store(state => state.recoveryError);
  return <>{recoveryError && <p className="notes-error-banner" role="alert">{recoveryError}</p>}<NotesContentBody store={store} /></>;
}

function NotesContentBody({ store }: { store: NotesStore }) {
  const loading = store((state) => state.loading);
  const selectedNote = store((state) => state.selectedNote);
  const mode = store((state) => state.mode);
  const error = store((state) => state.error);
  const selectedTag = store((state) => state.selectedTag);
  const sourceOnly = store((state) => state.sourceOnly);
  const query = store((state) => state.query);
  const snapshot = store((state) => state.snapshot);
  const hasImportPreview = store((state) => state.externalImport !== null);
  const pendingNote = store(state => state.pendingNote);

  if (pendingNote && (!selectedNote || mode !== "library")) return <PendingNoteEditor draft={pendingNote} />;
  if (hasImportPreview) return <NotesImportPreview store={store} />;
  if (mode === "new-notebook") return <NotebookForm store={store} />;
  if (mode === "capture") return <CaptureForm store={store} TagEditor={TagEditor} />;
  if (mode === "sync-settings") return <div className="notes-sync-settings">
    <button type="button" className="ui-button ui-button--ghost" onClick={() => store.setState({ mode: "library" })}>{t("Back")}</button>
    <NotesSyncTab getWorkspaceId={store.getState().getWorkspaceId} getSceneId={store.getState().getSceneId} />
  </div>;
  if (mode === "trash") return <TrashView store={store} />;
  if (loading && !selectedNote) {
    return <StateCard text={t("Loading notes…")} />;
  }
  if (selectedNote) return <>
    {pendingNote && <PendingNoteEditor draft={pendingNote} />}
    <NoteEditor store={store} hidden={!!pendingNote} />
  </>;
  if ((selectedTag || sourceOnly || query.trim()) && snapshot.notes.length > 0) {
    return <FilterResultsView store={store} />;
  }
  if (query.trim() && snapshot.notes.length === 0) {
    return (
      <Panel title={t("Search results")} description={t("No notes match your search.")}>
        <div className="notes-empty-actions">
          <button type="button" className="ui-button ui-button--ghost" onClick={() => store.getState().setQuery("")}>
            {t("Show all notes")}
          </button>
        </div>
      </Panel>
    );
  }
  if (error) {
    return (
      <Panel title={t("Notes unavailable")} description={error.message}>
        <button type="button" className="ui-button ui-button--primary" onClick={() => void store.getState().load()}>
          {t("Retry")}
        </button>
      </Panel>
    );
  }
  return <EmptyLibrary store={store} />;
}

function StateCard({ text }: { text: string }) {
  return <Panel title={text} description="" />;
}

function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="notes-state-panel ui-card">
      <h1>{title}</h1>
      {description ? <p>{description}</p> : null}
      {children}
    </section>
  );
}

function NotebookForm({ store }: { store: NotesStore }) {
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState(DEFAULT_NOTEBOOK_ICON);
  const [parentId, setParentId] = useState(store.getState().newNotebookParentId ?? "");
  const [error, setError] = useState<string | null>(null);
  const snapshot = store((state) => state.snapshot);
  const loading = store((state) => state.loading);
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  return (
    <Panel title={t("Create notebook")} description={t("Each notebook stores notes as Markdown files.")}>
      <form
        className="notes-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          try {
            await store.getState().createNotebook(title, icon, parentId || null);
          } catch (createError) {
            setError(createError instanceof Error ? createError.message : String(createError));
          }
        }}
      >
        <label>
          <span>{t("Notebook name")}</span>
          <input ref={inputRef} className="notes-field-input" required placeholder={t("My Notes")} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label htmlFor="notes-new-icon">
          <span>{t("Icon")}</span>
          <div className="notes-icon-box">
            <EmojiPicker
              onPick={setIcon}
              label={t("Choose an icon")}
              trigger={
                <input
                  id="notes-new-icon"
                  className="notes-field-input"
                  maxLength={8}
                  title={t("Choose an icon")}
                  value={icon}
                  onChange={(event) => setIcon(event.target.value)}
                />
              }
            />
          </div>
        </label>
        <div className="notes-form-field">
          <span>{t("Parent notebook")}</span>
          <Select
            id="notes-parent-notebook"
            value={parentId}
            label={t("Parent notebook")}
            options={[
              { value: "", label: t("Top level") },
              ...snapshot.notebooks.map((candidate) => ({
                value: candidate.id,
                label: candidate.title,
              })),
            ]}
            onChange={setParentId}
          />
        </div>
        {error ? <p className="notes-form-error">{error}</p> : null}
        <div className="notes-form-actions">
          <button type="button" className="ui-button ui-button--secondary" onClick={() => store.getState().setMode("library")}>
            {t("Cancel")}
          </button>
          <button type="submit" className="ui-button ui-button--primary" disabled={loading} aria-busy={loading}>
            {t("Create notebook")}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function TagEditor({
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
  const [input, setInput] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const composingRef = useRef(false);
  const pool = allTagSuggestions(snapshotTags).filter(
    (name) => !tags.includes(name) && (!input.trim() || name.toLowerCase().includes(input.trim().toLowerCase())),
  );
  const candidate = input.trim().replace(/^#/, "");
  if (
    candidate &&
    pool.length === 0 &&
    !tags.includes(candidate) &&
    !pool.includes(candidate)
  ) {
    pool.unshift(candidate);
  }
  const visiblePool = pool.slice(0, 16);
  const addTag = (value: string) => {
    const name = String(value).trim().replace(/^#/, "");
    if (!name || tags.includes(name)) return;
    onChange([...tags, name]);
    setInput("");
    setShowSuggestions(false);
    setActiveIndex(-1);
  };
  return (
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
        aria-expanded={showSuggestions && pool.length > 0}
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
          setActiveIndex(-1);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={(event) => {
          if (isImeComposing(event, composingRef.current)) return;
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            if (activeIndex >= 0 && visiblePool[activeIndex]) {
              addTag(visiblePool[activeIndex]);
            } else if (input.trim()) {
              addTag(input);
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
            setShowSuggestions(false);
            setActiveIndex(-1);
            (event.target as HTMLInputElement).blur();
          }
        }}
        onBlur={() => {
          // Commit the typed tag synchronously so a concurrent action (such as
          // clicking Save) sees it; otherwise the delayed commit would land
          // after the save and lose the tag.
          if (input.trim()) {
            addTag(input);
          } else {
            window.setTimeout(() => setShowSuggestions(false), 120);
          }
        }}
      />
      {showSuggestions && pool.length > 0 ? (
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
  );
}

function FilterResultsView({ store }: { store: NotesStore }) {
  const snapshot = store((state) => state.snapshot);
  const selectedTag = store((state) => state.selectedTag);
  const sourceOnly = store((state) => state.sourceOnly);
  const query = store((state) => state.query);
  const applyFilter = store((state) => state.applyFilter);
  const selectNote = store((state) => state.selectNote);
  const notebookNameById = new Map(
    snapshot.notebooks.map((notebook) => [notebook.id, notebook.title]),
  );
  const title = selectedTag
    ? `${t("Tag")} #${selectedTag}`
    : sourceOnly
      ? t("Web clips")
      : t("Search results");
  return (
    <section className="notes-results">
      <h1 className="notes-results-title">
        {title}
      </h1>
      <div className="notes-results-meta">
        <span aria-live="polite">
          {snapshot.notes.length} {t("notes")}
        </span>
        <button
          type="button"
          className="ui-button ui-button--ghost"
          onClick={() => void applyFilter({})}
        >
          {t("Show all notes")}
        </button>
      </div>
      {snapshot.notes.length === 0 ? (
        <p className="notes-results-empty">
          {selectedTag
            ? t("No notes match this tag yet.")
            : sourceOnly
              ? t("No web clips yet. Capture a public page to collect it here.")
              : t("No notes match your search.")}
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow-key navigation container for the results list; items remain individually keyboard-activatable */}
      <div
        className="notes-results-list"
        onKeyDown={(event) => {
          if (!(event.target as HTMLElement).matches(".notes-result-item")) return;
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(".notes-result-item"),
          );
          if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            if (items.length === 0) return;
            (event.key === "Home" ? items[0] : items[items.length - 1])?.focus();
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const index = items.indexOf(event.target as HTMLElement);
          if (index === -1) return;
          items[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
        }}
      >
        {snapshot.notes.map((note) => (
          // biome-ignore lint/a11y/useSemanticElements: ARIA button pattern preserved from the vanilla results list
          <div
            key={note.id}
            role="button"
            tabIndex={0}
            className="notes-result-item"
            onClick={() => void selectNote(note)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              if ((event.target as HTMLElement).closest?.("button")) return;
              event.preventDefault();
              void selectNote(note);
            }}
          >
            {note.icon ? <span className="notes-result-icon">{note.icon}</span> : null}
            <span className="notes-result-main">
              <strong>
                <HighlightedText text={note.title} query={query} />
              </strong>
              {notebookNameById.get(note.notebookId) ? (
                <span className="notes-result-notebook" translate="no">
                  {notebookNameById.get(note.notebookId)}
                </span>
              ) : null}
              {note.snippet ? (
                <span className="notes-result-snippet">
                  <HighlightedText text={stripMarkdown(note.snippet)} query={query} />
                </span>
              ) : null}
              {note.tags && note.tags.length > 0 ? (
                <span className="notes-result-tags">
                  {note.tags.map((tag) => (
                    <span key={tag} className="notes-result-tag" translate="no">
                      {tagIcon(tag)} {tag}
                    </span>
                  ))}
                </span>
              ) : null}
              <span>{formatDate(note.updatedAt)}</span>
            </span>
            <PinButton store={store} note={note} />
          </div>
        ))}
      </div>
    </section>
  );
}

function EmptyLibrary({ store }: { store: NotesStore }) {
  const isolated = store(state => state.isolated);
  const snapshot = store((state) => state.snapshot);
  const sourceOnly = store((state) => state.sourceOnly);
  const selectedTag = store((state) => state.selectedTag);
  const newNote = store((state) => state.newNote);
  const startCapture = store((state) => state.startCapture);
  const startNewNotebook = store((state) => state.startNewNotebook);
  const applyFilter = store((state) => state.applyFilter);
  if (sourceOnly) {
    return (
      <Panel title={t("Web clips")} description={t("No web clips yet. Capture a public page to collect it here.")}>
        <div className="notes-empty-actions">
          {!isolated && <button type="button" className="ui-button ui-button--primary" onClick={() => void startCapture()}>
            {t("Capture URL")}
          </button>}
          <button type="button" className="ui-button ui-button--ghost" onClick={() => void applyFilter({})}>
            {t("Show all notes")}
          </button>
        </div>
      </Panel>
    );
  }
  if (selectedTag) {
    return (
      <Panel title={`${t("Tag")} #${selectedTag}`} description={t("No notes match this tag yet.")}>
        <div className="notes-empty-actions">
          <button type="button" className="ui-button ui-button--primary" onClick={() => void newNote()}>
            {t("New note")}
          </button>
          <button type="button" className="ui-button ui-button--ghost" onClick={() => void applyFilter({})}>
            {t("Show all notes")}
          </button>
        </div>
      </Panel>
    );
  }
  return (
    <>
      {!isolated && <FirstRunGuide
        storageKey="notes"
        title={t("Your local Markdown library")}
        steps={[
          t("Create a notebook, then write or capture notes."),
          t("Organize with tags and folders, or drag notes between notebooks."),
          t("Bring notes into a conversation, export, or publish them."),
        ]}
        ctaLabel={t("Start writing")}
        onCta={() => {
          if (snapshot.notebooks.length) void newNote();
          else void startNewNotebook();
        }}
      />}
    <section className="notes-state-panel notes-empty-library ui-card">
      <div className="notes-empty-hero">
        <span className="notes-empty-hero-icon" aria-hidden="true">
          {snapshot.notebooks.length ? "📓" : "🗂️"}
        </span>
        <h1>{snapshot.notebooks.length ? t("No note selected") : t("Your local Notes library")}</h1>
        <p>
          {isolated && !snapshot.notebooks.length ? t("Create notebook") : snapshot.notebooks.length
            ? t("Choose a note from the function area or create a new one.")
            : t(
                "Create a notebook to start your local-first Markdown library: write notes, capture web pages, organize with tags, bring notes into a conversation, or publish them as a blog.",
              )}
        </p>
        <div className="notes-empty-actions">
          {snapshot.notebooks.length ? (
            <>
              <button
                type="button"
                className="ui-button ui-button--primary"
                title={`${t("New note")} (Ctrl+N)`}
                onClick={() => void newNote()}
              >
                {t("New note")}
              </button>
              {!isolated && <button type="button" className="ui-button ui-button--secondary" onClick={() => void startCapture()}>
                {t("Capture URL")}
              </button>}
            </>
          ) : (
            <button type="button" className="ui-button ui-button--primary" onClick={() => void startNewNotebook()}>
              {t("Create notebook")}
            </button>
          )}
        </div>
      </div>
      {!isolated && !snapshot.notebooks.length ? (
        <aside className="notes-empty-quickstart" aria-label={t("Quick start")}>
          <h2>{t("Quick start")}</h2>
          <ul>
            <li>
              <span className="notes-empty-step-icon" aria-hidden="true">
                📝
              </span>
              <span>{t("Create or open a note from the notebook tree")}</span>
            </li>
            <li>
              <span className="notes-empty-step-icon" aria-hidden="true">
                🌐
              </span>
              <span>{t("Capture a public web page into a note")}</span>
            </li>
            <li>
              <span className="notes-empty-step-icon" aria-hidden="true">
                💬
              </span>
              <span>{t("Discuss a note or selection in Chat")}</span>
            </li>
          </ul>
        </aside>
      ) : null}
    </section>
    </>
  );
}

function backlinkKindLabel(kind: string): string {
  if (kind === "wikilink") return t("Wiki link");
  if (kind === "reference") return t("Note reference");
  return kind;
}

function NoteEditor({ store, hidden }: { store: NotesStore; hidden: boolean }) {
  const isolated = store(state => state.isolated);
  const workflowBusy = store((state) => state.workflowBusy);
  const attachmentBusy = store((state) => state.attachmentTarget !== null);
  const editorLocked = store((state) => state.editorLocked);
  const note = store((state) => state.selectedNote) as Note;
  const openSource = store((state) => state.openSource);
  const draftTitle = store((state) => state.draftTitle);
  const draftIcon = store((state) => state.draftIcon);
  const draftContent = store((state) => state.draftContent);
  const draftTags = store((state) => state.draftTags);
  const backlinks = store((state) => state.backlinks);
  const similarNotes = store((state) => state.similarNotes);
  const snapshotNotes = store((state) => state.snapshot.notes);
  const preview = store((state) => state.preview);
  const dirty = store((state) => state.dirty);
  const saveState = store((state) => state.saveState);
  const focusTitleOnNextRender = store((state) => state.focusTitleOnNextRender);
  const editorConflict = store((state) => state.editorConflict);
  const missingNote = isMissingNoteError(editorConflict);
  const editorCopyPaused = store((state) => state.editorCopyPaused);
  const error = store((state) => state.error);
  const setDraft = store((state) => state.setDraft);
  const setPreview = store((state) => state.setPreview);
  const openNote = store((state) => state.openNote);
  const contentRef = useRef<HTMLTextAreaElement | null>(null);
  const noteKey = referenceKey(note);
  const editorPosition = useRef<{
    noteKey: string;
    value: string;
    start: number;
    end: number;
    direction: HTMLTextAreaElement["selectionDirection"];
    top: number;
    left: number;
  } | null>(null);
  const attachContent = useCallback((textarea: HTMLTextAreaElement | null) => {
    if (!textarea) return;
    contentRef.current = textarea;
    const position = editorPosition.current;
    editorPosition.current = null;
    if (position?.noteKey === noteKey && position.value === textarea.value) {
      textarea.setSelectionRange(position.start, position.end, position.direction);
      textarea.scrollTop = position.top;
      textarea.scrollLeft = position.left;
    }
    return () => {
      const { value, selectionStart: start, selectionEnd: end, selectionDirection: direction, scrollTop: top, scrollLeft: left } = textarea;
      editorPosition.current = { noteKey, value, start, end, direction, top, left };
      contentRef.current = null;
    };
  }, [noteKey]);
  useLayoutEffect(() => {
    if (editorPosition.current?.noteKey !== noteKey) editorPosition.current = null;
  }, [noteKey]);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const titleHintId = useId();
  const invalidTitle = titleTooLong(draftTitle);
  const previewRef = useRef<HTMLElement | null>(null);
  const [outlineCollapsed, setOutlineCollapsed] = useState(true);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const linkAnchor = useRef<{ noteKey: string; value: string; cursor: number } | null>(null);
  const [activeLinkIndex, setActiveLinkIndex] = useState(0);
  const composingRef = useRef(false);
  const [pasteNotice, setPasteNotice] = useState<{ noteKey: string; message: string } | null>(null);
  const readingMinutes = estimateReadingMinutes(draftContent);
  const startComposition = () => {
    composingRef.current = true;
    store.getState().cancelAutosave();
  };
  const endComposition = () => {
    composingRef.current = false;
    const state = store.getState();
    if (state.dirty) state.scheduleAutosave();
  };
  const editText = (patch: { title: string } | { content: string }) => {
    setDraft(patch);
    if (composingRef.current) store.getState().cancelAutosave();
  };
  useEffect(() => {
    const flushAutosave = () => {
      if (!composingRef.current) void store.getState().saveIfDirty();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushAutosave();
    };
    window.addEventListener("blur", flushAutosave);
    window.addEventListener("pagehide", flushAutosave);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("blur", flushAutosave);
      window.removeEventListener("pagehide", flushAutosave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [store]);

  useLayoutEffect(() => {
    const title = titleRef.current;
    if (!focusTitleOnNextRender || !title) return;
    restoreNewNoteFocus(focusTitleOnNextRender, title, contentRef.current);
    store.setState({ focusTitleOnNextRender: false });
  }, [focusTitleOnNextRender, store]);

  const selection = () => {
    if (preview && previewRef.current) {
      const windowSelection = window.getSelection();
      if (
        windowSelection &&
        windowSelection.rangeCount > 0 &&
        windowSelection.anchorNode &&
        previewRef.current.contains(windowSelection.anchorNode)
      ) {
        return windowSelection.toString().trim();
      }
      return "";
    }
    return (
      contentRef.current?.value.slice(
        contentRef.current.selectionStart ?? 0,
        contentRef.current.selectionEnd ?? 0,
      ).trim() ?? ""
    );
  };

  const currentSelectionRef = useRef("");
  const [hasSelection, setHasSelection] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: selection's only state dependency is preview, which is listed; the function is recreated each render so the captured copy is current.
  useEffect(() => {
    const sync = () => {
      const value = selection();
      currentSelectionRef.current = value;
      setHasSelection(Boolean(value));
    };
    sync();
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, [preview]);

  const linkSuggestions = linkOpen
    ? snapshotNotes
        .filter((candidate) => candidate.id !== note.id)
        .filter((candidate) => {
          const needle = linkQuery.trim().toLowerCase();
          return !needle || candidate.title.toLowerCase().includes(needle);
        })
        .sort((left, right) => left.title.localeCompare(right.title))
        .slice(0, 8)
    : [];

  const dismissLink = () => {
    linkAnchor.current = null;
    setLinkQuery("");
    setLinkOpen(false);
    setActiveLinkIndex(0);
  };

  const linkAtCaret = (textarea: HTMLTextAreaElement) => {
    const anchor = linkAnchor.current;
    return anchor?.noteKey === referenceKey(note) && anchor.value === textarea.value &&
      anchor.cursor === textarea.selectionStart && anchor.cursor === textarea.selectionEnd;
  };

  const syncEditorSelection = (textarea: HTMLTextAreaElement) => {
    currentSelectionRef.current = selection();
    if (linkAnchor.current && !linkAtCaret(textarea)) dismissLink();
  };

  const detectLink = (textarea: HTMLTextAreaElement) => {
    const { value, selectionStart, selectionEnd } = textarea;
    const match = selectionStart === selectionEnd && value.slice(0, selectionStart).match(/\[\[([^\]\n]*)$/);
    if (!match) { dismissLink(); return; }
    linkAnchor.current = { noteKey: referenceKey(note), value, cursor: selectionStart };
    setLinkQuery(match[1]);
    setLinkOpen(true);
    setActiveLinkIndex(0);
  };

  const insertLink = (title: string) => {
    const textarea = contentRef.current;
    if (!textarea || !linkAtCaret(textarea)) { dismissLink(); return; }
    const { value, selectionStart: cursor } = textarea;
    const match = value.slice(0, cursor).match(/\[\[([^\]\n]*)$/);
    if (!match) return;
    const start = cursor - match[0].length;
    const next = `${value.slice(0, start)}[[${title}]]${value.slice(cursor)}`;
    setDraft({ content: next });
    dismissLink();
    const cursorAfter = start + title.length + 4;
    window.requestAnimationFrame(() => {
      const el = contentRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(cursorAfter, cursorAfter);
    });
  };

  const applyMarkdownEdit = (edit: MarkdownEdit) => {
    const textarea = contentRef.current;
    if (!textarea || composingRef.current) return;
    applyMarkdownTextareaEdit(textarea, edit, (value) => setDraft({ content: value }));
  };

  const wrapSelection = (wrapper: string) => {
    const textarea = contentRef.current;
    if (!textarea) return;
    applyMarkdownEdit(
      wrapMarkdownSelection(
        draftContent,
        textarea.selectionStart ?? 0,
        textarea.selectionEnd ?? 0,
        wrapper,
      ),
    );
  };

  const wrapCodeBlock = () => {
    const textarea = contentRef.current;
    if (!textarea) return;
    const { value, selectionStart: start, selectionEnd: end } = textarea;
    const block = wrapMarkdownCodeBlock(value.slice(start, end), 0, end - start);
    applyMarkdownEdit(insertMarkdownBlock(value, start, end, block));
  };

  const insertPrefix = (prefix: string) => {
    const textarea = contentRef.current;
    if (!textarea) return;
    applyMarkdownEdit(
      insertMarkdownLinePrefix(draftContent, textarea.selectionStart ?? 0, prefix),
    );
  };

  const insertTable = () => {
    const textarea = contentRef.current;
    if (!textarea) return;
    const block = insertMarkdownTable("", 0, [t("Column 1"), t("Column 2")]);
    applyMarkdownEdit(insertMarkdownBlock(textarea.value, textarea.selectionStart, textarea.selectionStart, block));
  };

  const insertLinkMarkdown = () => {
    const textarea = contentRef.current;
    if (!textarea) return;
    applyMarkdownEdit(
      insertMarkdownLink(
        draftContent,
        textarea.selectionStart ?? 0,
        textarea.selectionEnd ?? 0,
      ),
    );
  };

  const csvToTable = () => {
    const textarea = contentRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const selected = draftContent.slice(start, end);
    const table = csvToMarkdownTable(selected);
    const block = table
      ? { next: table, cursor: table.length }
      : insertMarkdownTable("", 0, [t("Column 1"), t("Column 2")]);
    applyMarkdownEdit(insertMarkdownBlock(textarea.value, start, table ? end : start, block));
  };

  return (
    <>
      {editorLocked && <p className="ui-muted" role="status">{t("Finishing the note operation. Editing will resume shortly.")}</p>}
    <section className={hidden ? undefined : "notes-editor"} hidden={hidden} inert={editorLocked || hidden} aria-busy={editorLocked}>
      {!hidden && <NoteEditorToolbar store={store} note={note} />}
      {error && saveState !== "failed" && <div className="notes-error-banner" role="alert">{error.message}</div>}
      <div className="notes-title-row">
        <div className="notes-icon-box">
          <EmojiPicker
            onPick={(emoji) => setDraft({ icon: emoji })}
            label={t("Choose an icon")}
            trigger={
              <input
                className="notes-icon-input"
                value={draftIcon}
                placeholder={DEFAULT_NOTE_ICON}
                maxLength={8}
                aria-label={t("Icon")}
                title={t("Choose an icon")}
                onChange={(event) => setDraft({ icon: event.target.value })}
              />
            }
          />
        </div>
        <input
          ref={titleRef}
          className="notes-title-input"
          value={draftTitle}
          placeholder={t("Note title")}
          aria-label={t("Note title")}
          enterKeyHint="next"
          autoComplete="off"
          autoCapitalize="sentences"
          aria-invalid={invalidTitle || undefined}
          aria-describedby={invalidTitle ? titleHintId : undefined}
          spellCheck
          onChange={(event) => editText({ title: event.target.value })}
          onCompositionStart={startComposition}
          onCompositionEnd={endComposition}
          onKeyDown={(event) => {
            if (isImeComposing(event.nativeEvent, composingRef.current)) return;
            if (event.key === "Enter" && !preview) {
              event.preventDefault();
              contentRef.current?.focus();
            } else if (event.key === "Escape") {
              event.preventDefault();
              (event.target as HTMLInputElement).blur();
            }
          }}
        />
        <PinButton store={store} note={note} />
      </div>
      {invalidTitle && <div className="notes-error-banner" id={titleHintId} role="alert">{titleLimitMessage()}</div>}
      <TagEditor
        store={store}
        tags={draftTags}
        onChange={(tags) => setDraft({ tags })}
      />
      <NoteSourceDetails source={note.source} openSource={openSource} />
      <div className="notes-document-toolbar">
        {!isolated && <div className="notes-document-tools">
          <ToolbarButton
            label={attachmentBusy ? t("Adding attachment…") : t("Attach")}
            disabled={attachmentBusy}
            icon={ICONS.attach}
            className="notes-attach"
            variant="ui-button--ghost"
            onClick={() => {
              void store.getState().attachFile();
            }}
          />
          <ToolbarButton
            label={workflowBusy === "chat" ? t("Preparing Chat handoff…") : hasSelection ? t("Discuss selection") : t("Discuss in Chat")}
            icon={ICONS.chat}
            className="notes-use-in-chat"
            variant="ui-button--secondary"
            hint={`Ctrl+Enter · ${t("Selected text or whole note")}`}
            disabled={Boolean(workflowBusy) || !draftContent.trim()}
            title={
              !draftContent.trim() ? t("The input is empty or incomplete.") : undefined
            }
            onClick={() => {
              void store.getState().discussInChat(
                note,
                selection() || currentSelectionRef.current,
              );
            }}
          />
        </div>}
        {!preview && (
        <div className="notes-format-bar" role="toolbar" aria-label={t("Markdown formatting")}>
            <button
              type="button"
              className="notes-format-btn"
              title={t("Bold (Ctrl+B)")}
              aria-label={t("Bold (Ctrl+B)")}
              onClick={() => wrapSelection("**")}
            >
              <strong>B</strong>
            </button>
            <button
              type="button"
              className="notes-format-btn"
              title={t("Italic (Ctrl+I)")}
              aria-label={t("Italic (Ctrl+I)")}
              onClick={() => wrapSelection("*")}
            >
              <em>I</em>
            </button>
            <button
              type="button"
              className="notes-format-btn"
              title={t("Strikethrough")}
              aria-label={t("Strikethrough")}
              onClick={() => wrapSelection("~~")}
            >
              <s>S</s>
            </button>
            <label className="notes-format-color" title={t("Text color")}>
              <span aria-hidden="true">A</span>
              <select
                className="notes-format-color-input"
                aria-label={t("Text color")}
                value=""
                onChange={(event) => {
                  const textarea = contentRef.current;
                  const color = event.currentTarget.value;
                  if (!textarea || !color) return;
                  applyMarkdownEdit(colorMarkdownSelection(textarea.value, textarea.selectionStart, textarea.selectionEnd, color));
                }}
              >
                <option value="">{t("Text color")}</option>
                <option value="#d05258">{t("Red text")}</option>
                <option value="#3480cb">{t("Blue text")}</option>
                <option value="#328458">{t("Green")}</option>
                <option value="#9162c4">{t("Purple")}</option>
              </select>
            </label>
            {!isolated && <button
              type="button"
              className="notes-format-btn"
              title={t("Insert image")}
              aria-label={t("Insert image")}
              disabled={attachmentBusy}
              onClick={async event => {
                if (composingRef.current) return;
                const button = event.currentTarget;
                const editor = contentRef.current;
                const doc = button.ownerDocument;
                // Give the native picker a stable return target before the button is disabled.
                editor?.focus({ preventScroll: true });
                await store.getState().attachFile("image");
                const current = store.getState().selectedNote;
                if (editor?.isConnected && editor === contentRef.current && current && referenceKey(current) === noteKey &&
                    (doc.activeElement === doc.body || doc.activeElement === button)) {
                  editor.focus({ preventScroll: true });
                }
              }}
            >
              <Icon svg={ICONS.image} />
            </button>}
            <button
              type="button"
              className="notes-format-btn"
              title={t("Heading")}
              aria-label={t("Heading")}
              onClick={() => insertPrefix("## ")}
            >
              H
            </button>
            <NoteFormatOverflow>
              {onSelect => <>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Inline code")}
                  aria-label={t("Inline code")}
                  onClick={onSelect(() => wrapSelection("`"))}
                >
                  {t("Inline code")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Code block (Ctrl+Shift+K)")}
                  aria-label={t("Code block (Ctrl+Shift+K)")}
                  onClick={onSelect(wrapCodeBlock)}
                >
                  {t("Code block (Ctrl+Shift+K)")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Quote")}
                  aria-label={t("Quote")}
                  onClick={onSelect(() => insertPrefix("> "))}
                >
                  {t("Quote")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Bullet list")}
                  aria-label={t("Bullet list")}
                  onClick={onSelect(() => insertPrefix("- "))}
                >
                  {t("Bullet list")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Task list")}
                  aria-label={t("Task list")}
                  onClick={onSelect(() => insertPrefix("- [ ] "))}
                >
                  {t("Task list")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Table")}
                  aria-label={t("Table")}
                  onClick={onSelect(insertTable)}
                >
                  {t("Table")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Link")}
                  aria-label={t("Link")}
                  onClick={onSelect(insertLinkMarkdown)}
                >
                  {t("Link")}
                </button>
                <button
                  type="button"
                  className="notes-format-btn"
                  title={t("Convert CSV selection to table")}
                  aria-label={t("Convert CSV selection to table")}
                  onClick={onSelect(csvToTable)}
                >
                  {t("Convert CSV selection to table")}
                </button>
              </>}
            </NoteFormatOverflow>
        </div>
        )}
      </div>
      {preview ? (
        <NotePreview
          key={noteKey}
          articleRef={previewRef}
          content={draftContent}
          notebookId={note.notebookId}
          outlineCollapsed={outlineCollapsed}
          store={store}
          onSelection={() => {
            currentSelectionRef.current = selection();
          }}
          onToggleOutline={() => setOutlineCollapsed((value) => !value)}
        />
      ) : (
        <>
        <textarea
          ref={attachContent}
          className="notes-content-input"
          value={draftContent}
          placeholder={t("Write Markdown…")}
          aria-label={t("Note content")}
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck
          wrap="soft"
          onChange={(event) => {
            const textarea = event.target as HTMLTextAreaElement;
            editText({ content: textarea.value });
            if (!composingRef.current) detectLink(textarea);
          }}
          onPaste={(event) => {
            if (composingRef.current || editorLocked) return;
            setPasteNotice(null);
            const { clipboardData, currentTarget: textarea } = event;
            const html = clipboardData.getData("text/html");
            const pasted = html ? noteHtmlToMarkdown(html) : null;
            const image = Array.from(clipboardData.files ?? []).find((file) => /^image\/(png|jpeg|gif|webp)$/.test(file.type));
            if (pasted?.markdown) {
              event.preventDefault();
              const { value, selectionStart: start, selectionEnd: end } = textarea;
              applyMarkdownEdit(pasted.markdown.includes("\n")
                ? insertMarkdownBlock(value, start, end, { next: pasted.markdown, cursor: pasted.markdown.length })
                : replaceSelection(value, start, end, pasted.markdown));
            } else if (!isolated && image && !clipboardData.getData("text/plain").trim()) {
              event.preventDefault();
              if (!attachmentBusy) void store.getState().attachFile(image);
              else setPasteNotice({ noteKey, message: t("Wait for the current attachment before pasting an image.") });
              return;
            }
            if (pasted?.simplified) {
              setPasteNotice({ noteKey, message: t("Some rich formatting or links could not be kept in Markdown.") });
            }
          }}
          onSelect={(event) => syncEditorSelection(event.currentTarget)}
          onKeyUp={(event) => syncEditorSelection(event.currentTarget)}
          onMouseUp={(event) => syncEditorSelection(event.currentTarget)}
          onBlur={() => {
            const blurredAnchor = linkAnchor.current;
            if (!blurredAnchor) return;
            window.setTimeout(() => {
              if (linkAnchor.current === blurredAnchor) dismissLink();
            }, 120);
          }}
          onCompositionStart={() => { startComposition(); dismissLink(); }}
          onCompositionEnd={(event) => { endComposition(); detectLink(event.currentTarget); }}
          onKeyDown={(event) => {
            if (isImeComposing(event.nativeEvent, composingRef.current)) return;
            const suggestionAtCaret = linkOpen && linkAtCaret(event.currentTarget);
            if (linkOpen && !suggestionAtCaret) dismissLink();
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
              event.preventDefault();
              wrapSelection("**");
            } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "i") {
              event.preventDefault();
              wrapSelection("*");
            } else if (
              (event.ctrlKey || event.metaKey) &&
              event.shiftKey &&
              event.key.toLowerCase() === "k"
            ) {
              event.preventDefault();
              wrapCodeBlock();
            } else if (event.key === "Escape") {
              event.preventDefault();
              if (suggestionAtCaret) {
                dismissLink();
              } else {
                (event.target as HTMLTextAreaElement).blur();
              }
            } else if (suggestionAtCaret && linkSuggestions.length > 0 && event.key === "ArrowDown") {
              event.preventDefault();
              setActiveLinkIndex((current) => (current + 1) % linkSuggestions.length);
            } else if (suggestionAtCaret && linkSuggestions.length > 0 && event.key === "ArrowUp") {
              event.preventDefault();
              setActiveLinkIndex(
                (current) => (current - 1 + linkSuggestions.length) % linkSuggestions.length,
              );
            } else if (
              suggestionAtCaret &&
              linkSuggestions.length > 0 &&
              (event.key === "Tab" || event.key === "Enter")
            ) {
              event.preventDefault();
              insertLink(linkSuggestions[activeLinkIndex]?.title ?? linkSuggestions[0].title);
            } else if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !(event.ctrlKey || event.metaKey)
            ) {
              const textarea = event.currentTarget as HTMLTextAreaElement;
              const start = textarea.selectionStart;
              const end = textarea.selectionEnd;
              if (start !== end) return;
              const lineStart = draftContent.lastIndexOf("\n", start - 1) + 1;
              const line = draftContent.slice(lineStart, start);
              const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
              if (!listMatch) return;
              const [, indent, marker, content] = listMatch;
              event.preventDefault();
              if (!content) {
                setDraft({
                  content: `${draftContent.slice(0, lineStart)}${draftContent.slice(start)}`,
                });
                window.setTimeout(() => {
                  textarea.selectionStart = textarea.selectionEnd = lineStart;
                }, 0);
                return;
              }
              const numbered = marker.match(/^(\d+)([.)])$/);
              const nextMarker = numbered
                ? `${Number(numbered[1]) + 1}${numbered[2]}`
                : marker;
              const inserted = `\n${indent}${nextMarker} `;
              setDraft({
                content: `${draftContent.slice(0, start)}${inserted}${draftContent.slice(end)}`,
              });
              const cursor = start + inserted.length;
              window.setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd = cursor;
              }, 0);
            } else if (event.key === "Tab") {
              event.preventDefault();
              const textarea = event.currentTarget as HTMLTextAreaElement;
              const start = textarea.selectionStart;
              const end = textarea.selectionEnd;
              if (start === end) {
                if (event.shiftKey) {
                  const lineStart = draftContent.lastIndexOf("\n", start - 1) + 1;
                  const leading =
                    draftContent
                      .slice(lineStart)
                      .match(/^ {1,2}/)?.[0]?.length ?? 0;
                  if (leading > 0) {
                    setDraft({
                      content: `${draftContent.slice(
                        0,
                        lineStart,
                      )}${draftContent.slice(lineStart + leading)}`,
                    });
                    const cursor = Math.max(lineStart, start - leading);
                    window.setTimeout(() => {
                      textarea.selectionStart = textarea.selectionEnd = cursor;
                    }, 0);
                  }
                } else {
                  setDraft({
                    content: `${draftContent.slice(0, start)}  ${draftContent.slice(start)}`,
                  });
                  const cursor = start + 2;
                  window.setTimeout(() => {
                    textarea.selectionStart = textarea.selectionEnd = cursor;
                  }, 0);
                }
                return;
              }
              const blockStart = draftContent.lastIndexOf("\n", start - 1) + 1;
              const lineEnd = draftContent.indexOf("\n", end);
              const blockEnd = lineEnd === -1 ? draftContent.length : lineEnd;
              const block = draftContent.slice(blockStart, blockEnd);
              const nextBlock = event.shiftKey
                ? block
                    .split("\n")
                    .map((line) => line.replace(/^ {1,2}/, ""))
                    .join("\n")
                : block
                    .split("\n")
                    .map((line) => `  ${line}`)
                    .join("\n");
              setDraft({
                content: `${draftContent.slice(0, blockStart)}${nextBlock}${draftContent.slice(
                  blockEnd,
                )}`,
              });
              const cursor = event.shiftKey
                ? Math.max(blockStart, start - 2)
                : start + 2;
              window.setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd = cursor;
              }, 0);
            }
          }}
        ></textarea>
        {linkOpen && linkSuggestions.length > 0 ? (
          <div
            className="notes-link-suggestions"
            role="listbox"
            aria-label={t("Link to note")}
          >
            {linkSuggestions.map((suggestion, index) => (
              <button
                key={suggestion.id}
                type="button"
                className={`notes-link-suggestion${
                  index === activeLinkIndex ? " is-active" : ""
                }`}
                role="option"
                aria-selected={index === activeLinkIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveLinkIndex(index)}
                onClick={() => insertLink(suggestion.title)}
              >
                <span className="notes-link-suggestion-icon" aria-hidden="true">
                  {suggestion.icon || DEFAULT_NOTE_ICON}
                </span>
                <span translate="no">{suggestion.title}</span>
              </button>
            ))}
          </div>
        ) : null}
        </>
      )}
      {(editorConflict || (editorCopyPaused && !editorLocked)) && dirty ? (
        <div className="notes-error-banner" role="alert">
          <span className="notes-error-inline">
            {editorConflict && <span>{editorConflict.message}</span>}
            {editorCopyPaused && !missingNote && t("Autosave to the original note is paused. Check the destination notebook. Choose Save to update the original.")}
            <button
              type="button"
              className="ui-button ui-button--ghost ui-button--sm"
              disabled={editorLocked || (missingNote && attachmentBusy)}
              onClick={() => void (missingNote ? store.getState().keepDraftAndOpenTrash() : store.getState().reloadConflictedNote())}
            >
              {missingNote ? t("Keep draft and open trash") : t("Reload saved version")}
            </button>
          </span>
        </div>
      ) : null}
      {saveState === "failed" && error && !(error instanceof NoteTitleLimitError) &&
        <div className="notes-error-banner" role="alert">{error.message}</div>}
      <footer className="notes-editor-footer">
        {pasteNotice?.noteKey === noteKey && <p className="ui-muted" role="status">{pasteNotice.message}</p>}
        <p className="notes-editor-stats">
          <span title={t("Character count")}>{draftContent.length} {t("characters")}</span>
          {readingMinutes > 0 && <span title={t("Reading time")}>{" · "}≈ {readingMinutes} {t("min read")}</span>}
        </p>
        {note.updatedAt && <p className="notes-edited-at">{t("Last edited")}: {formatRelativeTime(note.updatedAt)}</p>}
      </footer>
      <NoteRelationshipStatus store={store} />
      {backlinks.length > 0 ? (
        <nav className="notes-backlinks" aria-label={t("Backlinks")}>
          <h2>{t("Backlinks")}</h2>
          <ul>
            {backlinks.map((backlink) => (
              <li key={`${backlink.notebookId}-${backlink.noteId}`}>
                <button
                  type="button"
                  className="notes-backlink"
                  title={backlink.title}
                  translate="no"
                  onClick={() => void openNote(backlink.notebookId, backlink.noteId)}
                >
                  <span className="notes-backlink-title" translate="no">{backlink.title}</span>
                  <span className="notes-backlink-kind" translate="yes">
                    {backlinkKindLabel(backlink.kind)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {similarNotes.length > 0 ? (
        <nav className="notes-backlinks" aria-label={t("Similar notes")}>
          <h2>{t("Similar notes")}</h2>
          <ul>
            {similarNotes.map((similar) => (
              <li key={`${similar.notebookId}-${similar.noteId}`}>
                <button
                  type="button"
                  className="notes-backlink"
                  title={similar.title}
                  translate="no"
                  onClick={() => void openNote(similar.notebookId, similar.noteId)}
                >
                  <span className="notes-backlink-title" translate="no">{similar.title}</span>
                  <span className="notes-backlink-kind" translate="no">
                    {similar.sharedTags.join(", ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </section>
    </>
  );
}
