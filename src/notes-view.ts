import { isImeComposing } from "@zicode/studio-sdk";
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NotesContent, NotesNav } from "./NotesApp";
import { readNoteSelection } from "./note-selection";
import { createNotesStore, type NotesState, type NotesStoreOptions, type ProjectInfo } from "./notesStore";
import { NotesPane } from "./notes-pane";

export interface NotesViewHandle {
  readonly handlesLocaleChange: true;
  renderNavigation(container: HTMLElement): void;
  renderContent(container: HTMLElement): void;
  setTarget(): Promise<void>;
  setProject(project: ProjectInfo | null): void;
  openNote(notebookId: string, noteId: string): Promise<void>;
  newNote(): Promise<void>;
  openSyncSettings(): Promise<void>;
  openAssociatedFile: NotesState["openAssociatedFile"];
  openWidgetShortcut: NotesState["openWidgetShortcut"];
  startCapture(): Promise<void>;
  captureChatExchange(input: { question?: string; answer?: string; sessionId?: string }): Promise<unknown>;
  receiveIncomingDraft(input: { title: string; content: string }, isCurrent: () => boolean, verify?: () => Promise<void>): Promise<void>;
  canDeactivate(): Promise<boolean>;
  destroy(): void;
}

// Both entry points mount the same editor. Host storage, tray and sync stay
// with the caller so the standalone page needs no desktop adapters.
export function setupNotesApp(options: NotesStoreOptions & { clearNotice?: () => void }) {
  const { clearNotice } = options;
  const store = createNotesStore(options);
  const stopNoticeReset = clearNotice && store.subscribe((state, previous) => {
    if ((state.transferBusy && !previous.transferBusy) ||
        (state.error && state.error !== previous.error) ||
        (state.pendingTag && !previous.pendingTag) ||
        (state.pendingNote && !previous.pendingNote) ||
        (state.dirty && !previous.dirty) ||
        state.selectedNote?.id !== previous.selectedNote?.id ||
        state.selectedNote?.notebookId !== previous.selectedNote?.notebookId) {
      clearNotice();
    }
  });

  let destroyed = false;
  let navRoot: Root | null = null;
  let navMount: HTMLElement | null = null;
  let contentRoot: Root | null = null;
  let contentMount: HTMLElement | null = null;

  function place(container: HTMLElement, mount: HTMLElement) {
    if (mount.parentElement === container) return;
    if (container.isConnected && mount.isConnected && typeof container.moveBefore === "function") {
      container.moveBefore(mount, null);
    } else {
      const active = document.activeElement;
      const focused = active instanceof HTMLElement && mount.contains(active);
      container.append(mount);
      if (focused && container.isConnected) active.focus({ preventScroll: true });
    }
  }

  function mountNavRoot(container: HTMLElement, element: ReactNode) {
    if (!navMount) {
      navMount = document.createElement("div");
      navMount.dataset.notesRoot = "nav";
      navRoot = createRoot(navMount);
    }
    // The shell can detach the sidebar when closing its mobile history entry.
    place(container, navMount);
    navRoot?.render(createElement(NotesPane.Provider, { value: container }, element));
  }

  function mountContentRoot(container: HTMLElement, element: ReactNode) {
    if (!contentMount) {
      contentMount = document.createElement("div");
      contentMount.dataset.notesRoot = "content";
      contentMount.className = "notes-main";
      contentRoot = createRoot(contentMount);
    }
    // Move our own tree. Recreating it would discard the selection and uncommitted tag input.
    place(container, contentMount);
    contentRoot?.render(createElement(NotesPane.Provider, { value: container }, element));
  }

  function ownsShortcut(target: EventTarget | null) {
    const hidden = '[hidden], [inert], [aria-hidden="true"]';
    if (!contentMount?.isConnected || contentMount.closest(hidden)) return false;
    if (!target || target === document.body || target === document.documentElement) {
      // A preview selection can own the shortcut even when the browser leaves focus on the body.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.rangeCount) {
        return selection.rangeCount === 1 &&
          contentMount.contains(selection.anchorNode) && contentMount.contains(selection.focusNode);
      }
      // Keep shell shortcuts when no control has focus, but never guess between two live views.
      const panes = document.querySelectorAll('[data-notes-root="content"]');
      return !Array.from(panes).some(pane => pane !== contentMount && !pane.closest(hidden));
    }
    if (!(target instanceof Element) || target.closest(hidden)) return false;
    const root = target.closest("[data-notes-root]");
    if (root) return root === contentMount || root === navMount;
    if (target === contentMount.parentElement || target === navMount?.parentElement) {
      // A host may focus its mount point. Do not claim it when another view shares it.
      return !Array.from(target.children).some(child =>
        child !== contentMount && child !== navMount && child.hasAttribute("data-notes-root") && !child.closest(hidden));
    }
    // PageHeaderActions can portal the controls out of the editor.
    const editorId = target.closest(".notes-editor-toolbar")?.getAttribute("aria-controls");
    return !!editorId && editorId === contentMount.querySelector(".notes-editor")?.id;
  }

  const handleKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) ||
        document.body.dataset.activePlugin !== "com.zicode.notes" || isImeComposing(event)) return;
    const target = event.target === document || event.target === document.body || event.target === document.documentElement
      ? document.activeElement : event.target;
    if (!ownsShortcut(target)) return;
    const state = store.getState();
    if (state.mode === "sync-settings" && !state.externalImport) return;
    const key = event.key.toLowerCase();
    if (event.shiftKey && key === "s") return;
    // Consume only Notes shortcuts. Native selection, copy and IME input still work in a review.
    const inspectingDraft = target instanceof Element && target.matches(".notes-draft-recovery textarea[readonly]");
    const blocked = inspectingDraft || state.externalImport || state.editorLocked || state.transferBusy || state.pendingNote;
    const shortcut = (action: () => void) => {
      event.preventDefault();
      if (!blocked && state.pendingTag?.commit() !== false) action();
    };
    if (key === "s" && state.pendingNote && !inspectingDraft) {
      event.preventDefault();
      state.pendingNote.requestSave();
      return;
    }
    if (key === "s") return shortcut(() => void state.saveEditor());
    if (!event.shiftKey && key === "e") return shortcut(() => state.setPreview(!state.preview));
    if (!event.shiftKey && key === "n") return shortcut(() => { if (!event.repeat) void state.newNote(); });
    if (!event.shiftKey && key === "d") return shortcut(() => {
      if (state.mode === "library" && state.draftContent.trim()) void state.duplicateNote();
    });
    if (event.shiftKey && key === "c") return shortcut(() => void state.copyNote());
    if (event.shiftKey && key === "d") return shortcut(() => void state.downloadNote());
    if (event.shiftKey && key === "t") return shortcut(() => void state.openTrash());
    if (!state.isolated && key === "enter" && !event.shiftKey) {
      const note = state.selectedNote;
      if (!note || !state.draftContent.trim()) return;
      event.preventDefault();
      if (blocked || state.mode !== "library") return;
      const selection = readNoteSelection(
        contentMount?.querySelector<HTMLTextAreaElement>(".notes-content-input"),
        contentMount?.querySelector<HTMLElement>(".notes-preview"),
      );
      if (selection !== null) void state.discussInChat(note, selection);
    }
  };
  document.addEventListener("keydown", handleKeydown);

  const view: NotesViewHandle = {
    handlesLocaleChange: true,
    renderNavigation(container) {
      if (destroyed) return;
      mountNavRoot(container, createElement(NotesNav, { store }));
      if (!store.getState().loading && store.getState().snapshot.notebooks.length === 0 && !store.getState().error) {
        void store.getState().load();
      }
    },
    renderContent(container) {
      if (destroyed) return;
      mountContentRoot(container, createElement(NotesContent, { store }));
      if (!store.getState().loading && store.getState().snapshot.notebooks.length === 0 && !store.getState().error) {
        void store.getState().load();
      }
    },
    setTarget() {
      return store.getState().setTarget();
    },
    setProject(project) {
      store.getState().setProject(project);
    },
    openNote(notebookId, noteId) {
      return store.getState().openNote(notebookId, noteId);
    },
    openWidgetShortcut(kind, location) {
      return store.getState().openWidgetShortcut(kind, location);
    },
    openSyncSettings() {
      return store.getState().openSyncSettings();
    },
    newNote() {
      return store.getState().newNote();
    },
    openAssociatedFile(file) {
      return store.getState().openAssociatedFile(file);
    },
    startCapture() {
      return store.getState().startCapture();
    },
    captureChatExchange(input) {
      return store.getState().captureChatExchange(input);
    },
    receiveIncomingDraft(input, isCurrent, verify) {
      return store.getState().receiveIncomingDraft(input, isCurrent, verify);
    },
    canDeactivate() {
      return store.getState().canDeactivate();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopNoticeReset?.();
      document.removeEventListener("keydown", handleKeydown);
      store.getState().destroy();
      navRoot?.unmount();
      navRoot = null;
      navMount?.remove();
      navMount = null;
      contentRoot?.unmount();
      contentRoot = null;
      contentMount?.remove();
      contentMount = null;
    },
  };
  return { store, view };
}
