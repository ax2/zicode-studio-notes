import { isImeComposing } from "@zicode/studio-sdk";
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NotesContent, NotesNav } from "./NotesApp";
import type { NotesState, NotesStore, ProjectInfo } from "./notesStore";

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
export function createNotesView(store: NotesStore, clearNotice?: () => void): NotesViewHandle {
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

  let navRoot: Root | null = null;
  let navMount: HTMLElement | null = null;
  let contentRoot: Root | null = null;
  let contentMount: HTMLElement | null = null;

  function mountNavRoot(container: HTMLElement, element: ReactNode) {
    if (!navMount) {
      navMount = document.createElement("div");
      navMount.dataset.notesRoot = "nav";
      navRoot = createRoot(navMount);
    }
    // The shell can detach the sidebar when closing its mobile history entry.
    if (navMount.parentElement !== container) container.append(navMount);
    navRoot?.render(element);
  }

  function mountContentRoot(container: HTMLElement, element: ReactNode) {
    if (contentRoot && contentMount?.parentElement === container) {
      contentRoot.render(element);
      return;
    }
    if (contentRoot) {
      contentRoot.unmount();
      contentRoot = null;
    }
    container.querySelector('[data-notes-root="content"]')?.remove();
    const wrapper = document.createElement("div");
    wrapper.dataset.notesRoot = "content";
    wrapper.className = "notes-main";
    container.append(wrapper);
    contentMount = wrapper;
    contentRoot = createRoot(wrapper);
    contentRoot.render(element);
  }

  const handleKeydown = (event: KeyboardEvent) => {
    if (document.body.dataset.activePlugin !== "com.zicode.notes" || isImeComposing(event)) return;
    const state = store.getState();
    if (state.mode === "sync-settings" && !state.externalImport) return;
    const meta = event.ctrlKey || event.metaKey;
    if (!meta) return;
    const key = event.key.toLowerCase();
    // Consume only Notes shortcuts. Native selection, copy and IME input still work in a review.
    const blocked = state.externalImport || state.editorLocked || state.transferBusy || state.pendingNote;
    const shortcut = (action: () => void) => {
      event.preventDefault();
      if (!blocked && state.pendingTag?.commit() !== false) action();
    };
    if (key === "s" && state.pendingNote) {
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
      let selection = "";
      if (state.preview) {
        const windowSelection = window.getSelection();
        const preview = document.querySelector(".notes-preview");
        if (
          windowSelection &&
          preview &&
          windowSelection.anchorNode &&
          preview.contains(windowSelection.anchorNode)
        ) {
          selection = windowSelection.toString().trim();
        }
      } else {
        const textarea = document.querySelector<HTMLTextAreaElement>(
          ".notes-content-input",
        );
        if (textarea) {
          selection = textarea.value
            .slice(textarea.selectionStart, textarea.selectionEnd)
            .trim();
        }
      }
      void state.discussInChat(note, selection);
    }
  };
  document.addEventListener("keydown", handleKeydown);

  return {
    handlesLocaleChange: true,
    renderNavigation(container) {
      mountNavRoot(container, createElement(NotesNav, { store }));
      if (!store.getState().loading && store.getState().snapshot.notebooks.length === 0 && !store.getState().error) {
        void store.getState().load();
      }
    },
    renderContent(container) {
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
      stopNoticeReset?.();
      document.removeEventListener("keydown", handleKeydown);
      store.getState().destroy();
      navRoot?.unmount();
      navRoot = null;
      navMount?.remove();
      navMount = null;
      contentRoot?.unmount();
      contentRoot = null;
      contentMount = null;
    },
  };
}
