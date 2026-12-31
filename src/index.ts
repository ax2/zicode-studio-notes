import { notifyNotesSyncLocalChange, watchNotesSyncLocalChanges } from "@zicode/studio-sdk";
import { createDesktopNoteDraftRepository } from "./desktop-draft-repository";
import { createDesktopShortcutRepository } from "./desktop-shortcut-repository";
import { createShortcutRepository } from "./shortcut-repository";
import { createTrayPinnedNotes } from "./tray-pinned-notes";
import type { NotesStoreOptions } from "./notesStore";
import { setupNotesApp as setupNotesView, type NotesViewHandle } from "./notes-view";

export const loadNotesSyncTab = () => import("./NotesSyncTab");

export interface NotesAppHandle extends NotesViewHandle {
  refreshTrayPinnedNotes(): Promise<void>;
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
  const { store, view } = setupNotesView({ ...options, draftRepository, shortcutRepository });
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
  let stopDeferredRefresh: (() => void) | undefined;
  const refreshSyncedNotes = async () => {
    const state = store.getState();
    if (!state.transferBusy) return state.load({ preserveSelection: true, refreshOpenNote: true });
    // Coalesce host notifications without superseding the import's own reread.
    if (stopDeferredRefresh) return;
    const workspace = getWorkspaceId(), scene = state.getSceneId();
    stopDeferredRefresh = store.subscribe(next => {
      if (next.transferBusy) return;
      stopDeferredRefresh?.();
      stopDeferredRefresh = undefined;
      if (workspace === getWorkspaceId() && scene === next.getSceneId()) {
        void next.load({ preserveSelection: true, refreshOpenNote: true });
      }
    });
  };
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

  return {
    ...view,
    async refreshTrayPinnedNotes() {
      await tray?.refresh();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", pulse);
      stopSyncRefresh();
      stopDeferredRefresh?.();
      stopTray?.();
      tray?.dispose();
      unlistenSyncChanges?.();
      view.destroy();
    },
  };
}

export { formatDate, parseTags, tagIcon } from "./notesLogic";
export { createNotesStore } from "./notesStore";
