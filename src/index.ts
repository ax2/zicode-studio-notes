import { notifyNotesSyncLocalChange, watchNotesSyncLocalChanges } from "@zicode/studio-sdk";
import { createElement, type ReactNode } from "react";
import { isImeComposing } from "@zicode/studio-sdk";
import { createRoot, type Root } from "react-dom/client";
import { createDesktopNoteDraftRepository } from "./desktop-draft-repository";
import { createDesktopShortcutRepository } from "./desktop-shortcut-repository";
import { NotesContent, NotesNav } from "./NotesApp";
import { createShortcutRepository } from "./shortcut-repository";
import { createTrayPinnedNotes } from "./tray-pinned-notes";
import {
  createNotesStore,
  type NotesState,
  type NotesStoreOptions,
  type ProjectInfo,
} from "./notesStore";

export interface NotesAppHandle {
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
  refreshTrayPinnedNotes(): Promise<void>;
  startCapture(): Promise<void>;
  captureChatExchange(input: { question?: string; answer?: string; sessionId?: string }): Promise<unknown>;
  receiveIncomingDraft(input: { title: string; content: string }, isCurrent: () => boolean, verify?: () => Promise<void>): Promise<void>;
  canDeactivate(): Promise<boolean>;
  destroy(): void;
}

type NotesAppOptions = NotesStoreOptions & {
  clearNotice?: () => void;
  enablePinnedNotesTray?: () => boolean;
  listenToSyncChanges?: (onChange: (workspaceId: unknown) => void) => Promise<() => void>;
};

export function setupNotesApp(options: NotesAppOptions): NotesAppHandle | null {
  if (!options.gateway) return null;
  const draftRepository = options.draftRepository ?? (
    options.invoke && navigator.platform.startsWith("Win")
      ? createDesktopNoteDraftRepository(options.invoke)
      : undefined
  );
  const nativeShortcuts = options.invoke && options.gateway.shortcuts?.bind(options.gateway);
  const shortcutRepository = options.shortcutRepository ?? (nativeShortcuts
    ? createDesktopShortcutRepository(nativeShortcuts)
    : createShortcutRepository());
  const store = createNotesStore({ ...options, draftRepository, shortcutRepository });
  const stopNoticeReset = options.clearNotice && store.subscribe((state, previous) => {
    if ((state.transferBusy && !previous.transferBusy) ||
        (state.error && state.error !== previous.error) ||
        (state.commitTagInput && !previous.commitTagInput) ||
        (state.pendingNote && !previous.pendingNote) ||
        (state.dirty && !previous.dirty) ||
        state.selectedNote?.id !== previous.selectedNote?.id ||
        state.selectedNote?.notebookId !== previous.selectedNote?.notebookId) {
      options.clearNotice?.();
    }
  });
  const { invoke } = options;
  const trayScope = () => {
    const target = options.getTarget?.();
    if (!options.enablePinnedNotesTray?.() || !target?.workspaceId) return;
    return { workspaceId: target.workspaceId, sceneId: target.sceneId ?? "programming" };
  };
  const tray = options.enablePinnedNotesTray && invoke
    ? createTrayPinnedNotes({
        scope: trayScope,
        repository: shortcutRepository,
        gateway: options.gateway,
        send: snapshot => invoke("set_desktop_pinned_notes", { snapshot }),
      })
    : null;
  const stopTray = tray && store.subscribe((state, previous) => {
    const scope = trayScope();
    if (scope && state.pinnedNotes !== previous.pinnedNotes && !state.shortcutsLoading &&
        state.shortcutsScope === JSON.stringify([scope.sceneId, scope.workspaceId])) {
      tray.update(scope, state.pinnedNotes);
    }
  });
  const getWorkspaceId = () => options.getTarget?.()?.workspaceId;
  const refreshSyncedNotes = () => store.getState().load({ preserveSelection: true, refreshOpenNote: true });
  const stopSyncRefresh = watchNotesSyncLocalChanges(getWorkspaceId, refreshSyncedNotes);
  // Only pulse the native scheduler. It owns consent, deadlines and deduplication.
  let ticking = false;
  let destroyed = false;
  const pulse = async () => {
    if (destroyed || !invoke) return;
    const workspaceId = getWorkspaceId(), sceneId = store.getState().getSceneId();
    if (!workspaceId || !sceneId || ticking) return;
    ticking = true;
    try {
      const result = await invoke("notes_sync_task", { request: { kind: "tick", workspaceId, sceneId } }) as { running?: boolean };
      if (result?.running && !destroyed && workspaceId === getWorkspaceId() && sceneId === store.getState().getSceneId()) {
        window.dispatchEvent(new CustomEvent("notes-sync-running", { detail: { workspaceId, sceneId } }));
      }
    } catch {
      // A closing workspace or a locked configuration can be retried next pulse.
    } finally { ticking = false; }
  };
  const timer = invoke && setInterval(pulse, 30_000);
  // WebView timers may be throttled in the tray. Ask the host once on return;
  // it still enforces the full interval, backoff, and current authorization.
  const resume = () => { if (document.visibilityState === "visible") void pulse(); };
  if (invoke) {
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", pulse);
  }
  let unlistenSyncChanges: (() => void) | undefined;
  void options.listenToSyncChanges?.((workspaceId) => {
    if (!destroyed && typeof workspaceId === "string" && workspaceId && workspaceId === getWorkspaceId()) {
      notifyNotesSyncLocalChange(workspaceId);
    }
  }).then((unlisten) => {
    if (destroyed) unlisten();
    else unlistenSyncChanges = unlisten;
  }).catch((error) => console.warn("Could not listen for Notes sync changes", error));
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
      if (!blocked && state.commitTagInput?.() !== false) action();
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
    if (!options.isolated && key === "enter" && !event.shiftKey) {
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
    async refreshTrayPinnedNotes() {
      await tray?.refresh();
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
      destroyed = true;
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", pulse);
      stopSyncRefresh();
      stopNoticeReset?.();
      stopTray?.();
      tray?.dispose();
      unlistenSyncChanges?.();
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

export { formatDate, parseTags, tagIcon } from "./notesLogic";
export { createNotesStore } from "./notesStore";
