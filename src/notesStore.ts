import { create } from "zustand";
import { friendlyPluginError, localizeHostError } from "@zicode/studio-sdk";
import { t } from "@zicode/studio-sdk";
import type { ModelToolChoice, ModelToolSelection } from "@zicode/studio-sdk";
import { createAttachmentUpload } from "./attachment-uploads";
import { standaloneBuild } from "./standalone-build";
import { createChatNoteCapture } from "./chat-note-capture";
import { createNoteDraftRecovery, type NoteRecoveryState } from "./draft-recovery";
import { createNoteDraftRepository, type NoteDraftRepository } from "./draft-repository";
import { createEditorConflict } from "./editor-conflict";
import { orderNotebooks, readNotebookLayout, reorderNotebooks, writeNotebookLayout } from "./notebook-layout";
import { revealNotebook } from "./notebook-tree";
import { createEditorMutations } from "./editor-mutations";
import { createEditorNavigation } from "./editor-navigation";
import { createNewNoteAction, type NewNoteCaret, type PendingNote } from "./new-note";
import { autosavePaused, createNoteEditorSave, editorFingerprint } from "./editor-save";
import { NoteFieldError, noteFieldIssue, NoteSizeError } from "./note-text";
import { createEditorTransition } from "./editor-transition";
import { notesImportError } from "./import-errors";
import { linkLookup } from "./note-link-targets";
import { createNoteRelationships, watchNoteRelationshipSelection } from "./note-relationships";
import { matchesNoteReference } from "./note-reference";
import { createNoteShortcuts, type NoteShortcutState } from "./note-shortcuts";
import { createNoteTransfers } from "./note-transfer";
import {
  AUTOSAVE_DELAY_MS,
  DEFAULT_NOTE_ICON,
  DEFAULT_NOTEBOOK_ICON,
  type Note,
  type Notebook,
  type NoteSummary,
  type NotesMode,
  type NotesSnapshot,
  sortNotesByRelevance,
  type TrashEntry,
} from "./notesLogic";
import type { NotesOperationScope } from "./operation-scope";
import { createNotesOperationScope } from "./operation-scope";
import { createShortcutRepository, referenceKey, type NoteReference, type NoteShortcuts, type ShortcutChange, type ShortcutRepository } from "./shortcut-repository";
import { defaultChooseFile, defaultChooseFolder, defaultDownloadFile, defaultFileToBase64 } from "./transfer-files";
import type { TrayNoteLocation } from "./tray-pinned-notes";
import { createTrashActions, type TrashExpectation } from "./trash-actions";
import { type CapturePreview, createCaptureActions } from "./capture-actions";
import { createNoteWorkflowActions, type NoteWorkflow } from "./workflow-actions";

export type ImportStrategy = "skip" | "merge" | "overwrite";

export interface ExternalNotesPreview {
  updates?: { matched: number; ambiguous: boolean };
  digest: string;
  preview: Array<{
    id: string;
    parentId?: string | null;
    title: string;
    noteCount: number;
    attachmentCount: number;
    titleExists: boolean;
    entries?: Array<{ title: string; snippet: string }>;
    conflicts?: Array<{
      title: string;
      sameTitle: boolean;
      sameContent: boolean;
      candidateCount?: number;
      existingNotebook: string;
      existingTitle: string;
    }> | null;
  }>;
  warnings: string[];
  duplicateReviewIncomplete?: boolean;
  ambiguousLinks?: boolean;
  sample?: { title: string; text: string };
  targetNotebooks?: Array<Pick<Notebook, "id" | "title"> & {
    risk?: { sameTitle: number; sameContent: number };
  }>;
}

interface ExternalNotesSelection {
  initialTarget?: string;
  source: File | File[];
  name: string;
  locale: string;
  report: ExternalNotesPreview;
}

export interface NotesGatewayLike {
  shortcuts?(sceneId: string, workspaceId: string, action: ShortcutChange | { kind: "read" }, legacy?: NoteShortcuts): Promise<unknown>;
  listModels?(sceneId: string): Promise<{ models: ModelToolChoice[] }>;
  list(sceneId: string, workspaceId: string, filters: { includeTagIndex?: boolean; notebookId?: string | null; query?: string; tag?: string | null; sourceOnly?: boolean }): Promise<{ snapshot?: NotesSnapshot }>;
  get(sceneId: string, workspaceId: string, notebookId: string, noteId: string): Promise<{ note: Note }>;
  knowledge(sceneId: string, workspaceId: string): Promise<{
    snapshot?: {
      incomplete?: boolean;
      links?: Array<{
        fromNotebookId: string;
        fromNoteId: string;
        fromTitle: string;
        toNotebookId: string;
        toNoteId: string;
        toTitle: string;
        kind: string;
      }>;
      similar?: Array<{
        leftNotebookId: string;
        leftNoteId: string;
        leftTitle: string;
        rightNotebookId: string;
        rightNoteId: string;
        rightTitle: string;
        sharedTags: string[];
      }>;
    };
  }>;
  createNotebook(sceneId: string, workspaceId: string, params: { title: string; icon?: string; parentId?: string | null }): Promise<{ notebook: Notebook }>;
  saveNotebookOrder?(sceneId: string, workspaceId: string, expectedOrder: string[] | null, order: string[]): Promise<unknown>;
  updateNotebook(sceneId: string, workspaceId: string, params: { notebookId: string; title: string; icon: string; parentId?: string | null }): Promise<unknown>;
  deleteNotebook(sceneId: string, workspaceId: string, notebookId: string): Promise<unknown>;
  create(sceneId: string, workspaceId: string, notebookId: string, params: { title: string; content?: string; tags?: string[]; icon?: string }): Promise<{ note: Note }>;
  save(sceneId: string, workspaceId: string, note: Note): Promise<{ note: Note }>;
  delete(sceneId: string, workspaceId: string, note: NoteSummary): Promise<unknown>;
  moveNote(sceneId: string, workspaceId: string, params: { notebookId: string; noteId: string; targetNotebookId: string; expectedVersion?: string | number }): Promise<unknown>;
  capture(sceneId: string, workspaceId: string, notebookId: string, params: { url: string; title?: string; tags?: string[] }): Promise<{ note: Note; duplicate?: boolean }>;
  capturePreview(sceneId: string, workspaceId: string, params: { url: string }): Promise<{
    title: string;
    markdown: string;
    finalUrl: string;
    author?: string;
    publishedAt?: string;
    siteName?: string;
    image?: string;
    duplicate: boolean;
  }>;
  summarize(
    sceneId: string,
    workspaceId: string,
    params: { text: string; title?: string; model?: string; provider?: string },
  ): Promise<{ summary: string; model: string; charCount: number }>;
  uploadAttachment(sceneId: string, workspaceId: string, note: Note, params: { fileName: string; mimeType: string; dataBase64: string }): Promise<{ attachment: { markdown: string } }>;
  attachmentUrl(sceneId: string, workspaceId: string, note: Note, attachmentId: string): string;
  importMarkdown(sceneId: string, workspaceId: string, notebookId: string, fileName: string, markdown: string): Promise<{ note: Note }>;
  exportBackup(sceneId: string, workspaceId: string, notebookId: string): Promise<{ backup: unknown }>;
  exportAllBackup(sceneId: string, workspaceId: string): Promise<{ backup: unknown }>;
  importBackup(sceneId: string, workspaceId: string, backup: unknown): Promise<{ notebook: Notebook }>;
  importFolder?(sceneId: string, workspaceId: string, files: File[], confirmedDigest?: string, strategy?: ImportStrategy): Promise<ExternalNotesPreview & { notebooks?: Notebook[]; skippedNotes?: number }>;
  importExternal?(
    sceneId: string,
    workspaceId: string,
    file: File,
    confirmedDigest?: string,
    targetNotebookId?: string,
    strategy?: ImportStrategy,
  ): Promise<ExternalNotesPreview & { notebooks?: Notebook[]; note?: Note; skippedNotes?: number }>;
  importAllBackup(sceneId: string, workspaceId: string, backup: unknown): Promise<{ notebooks: Notebook[] }>;
  rebuild(sceneId: string, workspaceId: string, notebookId: string): Promise<{ report: { validNotes: number; invalidFiles: unknown[]; orphanAttachmentDirectories?: string[] } }>;
  listTrash(sceneId: string, workspaceId: string, notebookId?: string): Promise<{ trash?: TrashEntry[] }>;
  restoreTrash(sceneId: string, workspaceId: string, notebookId: string, noteId: string, expected?: TrashExpectation): Promise<{ note: Note }>;
  purgeTrash(sceneId: string, workspaceId: string, notebookId: string, noteId: string, expected?: TrashExpectation): Promise<unknown>;
  emptyTrash(sceneId: string, workspaceId: string, notebookId?: string): Promise<{ emptied: number }>;
}

export interface NoteBacklink {
  notebookId: string;
  noteId: string;
  title: string;
  kind: string;
}

export interface SimilarNote {
  notebookId: string;
  noteId: string;
  title: string;
  sharedTags: string[];
}

export interface NotesStoreOptions {
  models?: import("@zicode/studio-sdk").StudioModels;
  isolated?: boolean;
  shortcutRepository?: ShortcutRepository;
  draftRepository?: NoteDraftRepository;
  gateway: NotesGatewayLike;
  getTarget?: () => { sceneId?: string; workspaceId?: string } | null;
  getProject?: () => ProjectInfo | null;
  notify?: (message: string) => void;
  confirmRestore?: (message: string) => boolean | Promise<boolean>;
  confirmPublish?: (message: string) => boolean | Promise<boolean>;
  confirmDelete?: (message: string) => boolean | Promise<boolean>;
  chooseFile?: (accept: string) => Promise<File | null>;
  chooseFolder?: () => Promise<File[]>;
  downloadFile?: (fileName: string, content: string, type: string) => void;
  onUseInChat?: (note: Note, selection: string, scope: NotesOperationScope) => void | Promise<void>;
  onOpenSource?: (url: string, scope: NotesOperationScope) => Promise<void>;
  fileToBase64?: (file: File) => Promise<string>;
  invoke?: (command: string, params?: Record<string, unknown>) => Promise<unknown>;
  renderMarkdown?: (markdown: string) => string;
}

export interface ProjectInfo {
  id: string;
  path: string;
  name: string;
}

export interface NotesState extends NoteRecoveryState, NoteShortcutState {
  readonly isolated: boolean;
  readonly models?: NotesStoreOptions["models"];
  readonly syncInvoke?: NotesStoreOptions["invoke"];
  readonly syncLeaveGuard: { current: (() => Promise<boolean>) | null };
  readonly canImportFile: boolean;
  readonly canImportFolder: boolean;
  workflowBusy: NoteWorkflow | null;
  canDeactivate(): Promise<boolean>;
  openSource?: (url: string) => Promise<void>;
  attachmentTarget: Pick<Note, "notebookId" | "id"> | null;
  editorLocked: boolean;
  relationshipLoading: boolean;
  relationshipError: string | null;
  relationshipIncomplete: boolean;
  transferBusy: boolean;
  restoreError: Error | null;
  externalImport: ExternalNotesSelection | null;
  summaryModel: ModelToolSelection | null;
  setSummaryModel(value: ModelToolSelection | null): void;
  getSceneId(): string;
  getWorkspaceId(): string;
  loadSummaryModels(): Promise<ModelToolChoice[]>;
  snapshot: NotesSnapshot;
  linkLookup?: ReturnType<typeof linkLookup>;
  project: ProjectInfo | null;
  selectedNotebookId: string | null;
  selectedNote: Note | null;
  loading: boolean;
  capturing: boolean;
  error: Error | null;
  trash: TrashEntry[];
  trashLoading: boolean;
  trashBusy: boolean;
  trashLoaded: boolean;
  trashError: string | null;
  mode: NotesMode;
  summary: string | null;
  summarizing: boolean;
  newNotebookParentId: string | null;
  dirty: boolean;
  saveState: "idle" | "dirty" | "saving" | "saved" | "failed";
  editorConflict: Error | null;
  preview: boolean;
  query: string;
  selectedTag: string | null;
  sourceOnly: boolean;
  sortMode: "updated" | "title";
  focusTitleOnNextRender: boolean | NewNoteCaret;
  pendingNote: PendingNote | null;
  editingNotebookId: string | null;
  recentNoteIds: string[];
  recentNotes: NoteSummary[];
  pinnedNoteIds: string[];
  pinnedNotes: NoteSummary[];
  moveNote: NoteSummary | null;
  dragTargetId: string | null;
  selectMode: boolean;
  selectedNoteIds: string[];
  expandedNotebookIds: Set<string>;
  notebookOrder: string[];
  reorderNotebook(sourceId: string, targetId: string, after?: boolean): void;
  deleteNoteFromList(note: NoteSummary): Promise<void>;
  expandedNavSections: Map<string, boolean>;
  draftTitle: string;
  draftIcon: string;
  draftContent: string;
  draftTags: string[];
  pendingTag: { invalid: boolean; commit(): boolean } | null;
  backlinks: NoteBacklink[];
  similarNotes: SimilarNote[];
  saveDisabled: boolean;
  load(options?: { preserveSelection?: boolean; refreshOpenNote?: boolean | "import" }): Promise<void>;
  applyFilter(options?: { tag?: string | null; sourceOnly?: boolean }): Promise<void>;
  selectNote(summary: NoteSummary): Promise<Note | undefined>;
  loadBacklinks(note: Note): Promise<void>;
  openNote(notebookId: string, noteId: string): Promise<void>;
  openWidgetShortcut(kind: "new" | "pinned" | "recent", location?: TrayNoteLocation): Promise<void>;
  selectNotebook(id: string, expand?: boolean): Promise<void>;
  resolveRecentNotes(): Promise<void>;
  resolvePinnedNotes(): Promise<void>;
  togglePinned(noteId: string, notebookId?: string): void;
  discussInChat(note: Note, selection: string): Promise<void>;
  attachmentUrl(note: Note, attachmentId: string): string;
  newNote(notebookId?: string): Promise<void>;
  duplicateNote(): Promise<void>;
  startCapture(notebookId?: string): Promise<void>;
  summarizeText(text: string, title?: string): Promise<string | null>;
  clearSummary(): void;
  captureChatExchange(input: { question?: string; answer?: string; sessionId?: string }): Promise<Note>;
  createNotebook(title: string, icon: string, parentId?: string | null): Promise<void>;
  deleteNotebook(notebookId: string): Promise<void>;
  updateNotebook(notebookId: string, title: string, icon: string, parentId?: string | null, isDraftCurrent?: () => boolean): Promise<void>;
  deleteSelectedNote(): Promise<void>;
  loadTrash(): Promise<void>;
  restoreFromTrash(entry: TrashEntry): Promise<void>;
  purgeFromTrash(entry: TrashEntry): Promise<void>;
  emptyTrash(confirmedBatch?: string): Promise<void>;
  saveEditor(silent?: boolean): Promise<void>;
  reloadConflictedNote(): Promise<void>;
  keepDraftAndOpenTrash(): Promise<void>;
  saveIfDirty(): Promise<void>;
  markDirty(): void;
  scheduleAutosave(): void;
  cancelAutosave(): void;
  setQuery(query: string): void;
  setSortMode(mode: "updated" | "title"): void;
  setMode(mode: NotesMode): void;
  openTrash(): Promise<void>;
  openSyncSettings(): Promise<void>;
  startNewNotebook(parentId?: string): Promise<void>;
  setEditingNotebook(id: string | null): void;
  setDraft(patch: { title?: string; icon?: string; content?: string; tags?: string[] }): void;
  setPreview(preview: boolean): void;
  syncDraftFromNote(): void;
  toggleNotebookExpanded(id: string, force?: boolean): void;
  toggleNavSection(title: string, currentExpanded: boolean): void;
  openMovePopover(note: NoteSummary): void;
  closeMovePopover(): void;
  moveNoteTo(sourceNotebookId: string, noteId: string, targetNotebookId: string): Promise<void>;
  toggleSelectMode(): void;
  toggleNoteSelected(note: NoteReference): void;
  clearNoteSelection(): void;
  moveSelectedNotes(targetNotebookId: string): Promise<void>;
  deleteSelectedNotes(): Promise<void>;
  setDragTarget(id: string | null): void;
  attachFile(source?: "image" | File): Promise<void>;
  importMarkdown(): Promise<void>;
  exportBackup(): Promise<void>;
  exportAllBackup(): Promise<void>;
  importBackup(): Promise<void>;
  importAllBackup(): Promise<void>;
  selectExternalImport(kind?: "document" | "evernote" | "markdown"): Promise<void>;
  openAssociatedFile(file: File): Promise<void>;
  selectFolderImport(): Promise<void>;
  refreshExternalImport(): Promise<void>;
  commitExternalImport(targetNotebookId?: string, strategy?: ImportStrategy): Promise<void>;
  cancelExternalImport(): void;
  downloadNote(): Promise<void>;
  copyNote(): Promise<void>;
  rebuildIndex(): Promise<void>;
  publishAstro(): Promise<void>;
  captureUrl(input: { url: string; title: string; notebookId: string; tags: string[] }): Promise<void>;
  capturePreviewUrl(url: string): Promise<CapturePreview | null>;
  invalidateCaptureView(clearSource?: boolean): void;
  setTarget(): Promise<void>;
  setProject(project: ProjectInfo | null): void;
  destroy(): void;
}

export function createNotesStore(options: NotesStoreOptions) {
  const gateway = options.gateway;
  const getTarget = options.getTarget ?? (() => null);
  const notify = options.notify ?? (() => {});
  const confirmPublish = options.confirmPublish ?? ((message: string) => globalThis.confirm(message) ?? false);
  const confirmDelete = options.confirmDelete ?? ((message: string) => globalThis.confirm(message) ?? false);
  const chooseFile = options.chooseFile ?? defaultChooseFile;
  const chooseFolder = options.chooseFolder ?? defaultChooseFolder;
  const downloadFile = options.downloadFile ?? defaultDownloadFile;
  const { onUseInChat, onOpenSource } = options;
  const fileToBase64 = options.fileToBase64 ?? defaultFileToBase64;
  const invoke = options.invoke;
  const sceneId = () => getTarget()?.sceneId ?? "programming";
  const workspaceId = () => getTarget()?.workspaceId ?? "";

  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let loadSequence = 0;
  let noteSelectionSequence = 0;
  let editorViewRevision = 0;
  let widgetShortcutSequence = 0;
  let stopRelationshipWatch = () => {};
  let stopDraftWatch = () => {};
  let stopDraftLifecycle = () => {};
  let stopShortcutWatch = () => {};
  let stopLayoutWatch = () => {};
  let stopEditorViewWatch = () => {};
  let chat: ReturnType<typeof createChatNoteCapture> | undefined;
  const layoutScope = () => JSON.stringify([sceneId(), workspaceId()]);
  let shortcuts!: ReturnType<typeof createNoteShortcuts>;
  let recovery!: ReturnType<typeof createNoteDraftRecovery>;
  const operationScope = createNotesOperationScope(getTarget);
  let activeScene = sceneId();
  let activeWorkspace = workspaceId();
  const orderSession = () => ({ saved: undefined as string[] | null | undefined, pending: 0, revision: 0, triedMigration: false, tail: Promise.resolve() });
  let ordering = orderSession();

  const store = create<NotesState>()((set, get) => {
    const guard = createEditorTransition({ get, set, capture: operationScope.capture, localize: localizeNotesHostError });
    function persistOrder(ids: string[]) {
      const session = ordering;
      const scope = operationScope.capture();
      const save = gateway.saveNotebookOrder;
      if (!save || session.saved === undefined) return;
      const revision = ++session.revision;
      session.pending++;
      session.tail = session.tail.then(async () => {
        try {
          if (session.saved === undefined) return;
          await save.call(gateway, scope.sceneId, scope.workspaceId, session.saved, ids);
          session.saved = ids;
          if (scope.isCurrent()) writeNotebookLayout(layoutScope(), [], get().expandedNotebookIds);
        } catch (error) {
          // A second window or sync may have won this write. Reload its order;
          // queued drags must never overwrite it using a newly fetched baseline.
          session.saved = undefined;
          if (scope.isCurrent()) {
            notify(localizeNotesHostError(error).message);
          }
        } finally {
          session.pending--;
          if (scope.isCurrent() && revision === session.revision && session.saved === undefined) await get().load();
        }
      });
    }
    if (!standaloneBuild) chat = createChatNoteCapture({ get, set, gateway, capture: operationScope.capture, notify });
    recovery = createNoteDraftRecovery({ get, set, capture: operationScope.capture, repository: options.draftRepository ?? createNoteDraftRepository(), guard, gateway, download: downloadFile, notify });
    const editorSave = createNoteEditorSave({ get, set, gateway, capture: operationScope.capture, notify, localize: localizeNotesHostError });
    shortcuts = createNoteShortcuts({ get, set, capture: operationScope.capture, gateway, repository: options.shortcutRepository ?? createShortcutRepository(), notify });
    return {
    isolated: options.isolated === true,
    models: options.models,
    syncInvoke: options.isolated ? undefined : invoke,
    syncLeaveGuard: { current: null },
    canImportFile: !!gateway.importExternal,
    canImportFolder: !!gateway.importFolder,
    ...recovery.actions,
    ...shortcuts.actions,
    ...createCaptureActions({ get, set, gateway, capture: operationScope.capture, guard, notify, localize: localizeNotesHostError }, options.isolated),
    async canDeactivate() {
      const ticket = await guard.prepare();
      if (!ticket?.unchanged()) return false;
      const check = ticket.state.syncLeaveGuard.current;
      return !check || (await check() && ticket.unchanged());
    },
    openSource: onOpenSource ? (url) => onOpenSource(url, operationScope.capture()) : undefined,
    workflowBusy: null,
    ...createNoteWorkflowActions({ get, set, gateway, guard, capture: operationScope.capture, notify, localize: localizeNotesHostError, confirmPublish, invoke, onUseInChat }),
    attachmentTarget: null,
    editorLocked: false,
    ...createEditorNavigation({ get, set, gateway, guard, notify, localize: localizeNotesHostError }),
    pendingNote: null,
    newNote: createNewNoteAction({ get, set, gateway, guard, capture: operationScope.capture,
      retain: recovery.retainNewNote, localize: localizeNotesHostError }),
    ...createEditorMutations({ get, set, gateway, guard, capture: operationScope.capture, notify, confirmDelete, moveShortcuts: shortcuts.moved, localize: localizeNotesHostError }),
    transferBusy: false,
    restoreError: null,
    externalImport: null,
    summaryModel: null,
    getSceneId: sceneId,
    getWorkspaceId: workspaceId,
    snapshot: { notebooks: [], notes: [], tags: [] },
    project: normalizeProject(options.getProject?.()),
    selectedNotebookId: null,
    selectedNote: null,
    loading: false,
    capturing: false,
    error: null,
    trash: [],
    trashLoading: false,
    trashBusy: false,
    trashLoaded: false,
    trashError: null,
    mode: "library",
    summary: null,
    summarizing: false,
    dirty: false,
    saveState: "idle",
    editorConflict: null,
    preview: false,
    query: "",
    selectedTag: null,
    sourceOnly: false,
    sortMode: "updated",
    focusTitleOnNextRender: false,
    editingNotebookId: null,
    newNotebookParentId: null,
    recentNoteIds: [],
    recentNotes: [],
    pinnedNoteIds: [],
    pinnedNotes: [],
    moveNote: null,
    dragTargetId: null,
    selectMode: false,
    selectedNoteIds: [],
    ...readNotebookLayout(layoutScope()),
    expandedNavSections: new Map(),
    draftTitle: "",
    draftIcon: "",
    draftContent: "",
    draftTags: [],
    pendingTag: null,
    relationshipLoading: false, relationshipError: null, relationshipIncomplete: false,
    backlinks: [],
    similarNotes: [],
    saveDisabled: true,

    async load({ preserveSelection = true, refreshOpenNote = false } = {}) {
      const state = get();
      const scope = operationScope.capture();
      const request = ++loadSequence;
      const selection = noteSelectionSequence;
      const view = editorViewRevision;
      const editor = editorFingerprint(state);
      const orderRevision = ordering.revision;
      const orderIdleAtStart = ordering.pending === 0;
      const current = () => scope.isCurrent() && request === loadSequence;
      set({ loading: true, error: null });
      try {
        const response = await gateway.list(scope.sceneId, scope.workspaceId, {
          notebookId: null,
          query: state.query,
          tag: state.selectedTag,
          sourceOnly: state.sourceOnly,
          includeTagIndex: true,
        });
        if (!current()) return;
        const live = get();
        const snapshot = response.snapshot ?? { notebooks: [], notes: [], tags: [] };
        if (state.query.trim()) {
          snapshot.notes = sortNotesByRelevance(snapshot.notes, state.query);
        }
        let selectedNotebookId = live.selectedNotebookId;
        if (selectedNotebookId && !snapshot.notebooks.some((n) => n.id === selectedNotebookId)) {
          selectedNotebookId = null;
        }
        let selectedNote = live.selectedNote;
        const selectionChanged = live.selectedNote?.id !== state.selectedNote?.id || live.selectedNote?.notebookId !== state.selectedNote?.notebookId;
        // A filtered or bounded list cannot prove that the open note was deleted.
        if (!((preserveSelection || selectionChanged) && selectedNote)) {
          if (!live.dirty && !live.pendingTag) selectedNote = null;
        }
        let ranks = live.notebookOrder;
        const freshOrder = orderIdleAtStart && !ordering.pending && orderRevision === ordering.revision && snapshot.notebookOrder !== undefined;
        if (freshOrder) {
          ordering.saved = snapshot.notebookOrder;
          ranks = snapshot.notebookOrder ?? readNotebookLayout(layoutScope()).notebookOrder;
        }
        snapshot.notebooks = orderNotebooks(snapshot.notebooks, ranks);
        set({ snapshot, selectedNotebookId, selectedNote, notebookOrder: ranks,
          linkLookup: linkLookup(snapshot, state, gateway, scope) });
        if (freshOrder && ordering.saved === null && !ordering.triedMigration && ranks.some(id => snapshot.notebooks.some(book => book.id === id))) {
          ordering.triedMigration = true;
          persistOrder(snapshot.notebooks.map(book => book.id));
        }
        // Only the committing import may refresh its own editor while the transfer
        // lock is held. Background sync must wait for an idle editor.
        const canRefreshEditor = () => {
          const currentState = get();
          return current() && selection === noteSelectionSequence && view === editorViewRevision &&
            !currentState.dirty && !currentState.editorLocked && !currentState.pendingNote &&
            currentState.transferBusy === (refreshOpenNote === "import") &&
            !currentState.pendingTag && !currentState.attachmentTarget && !currentState.editorConflict &&
            editorFingerprint(currentState) === editor &&
            currentState.selectedNote === state.selectedNote &&
            currentState.selectedNote?.id === state.selectedNote?.id &&
            currentState.selectedNote?.notebookId === state.selectedNote?.notebookId;
        };
        if (refreshOpenNote && state.selectedNote && !state.dirty && canRefreshEditor()) {
          const note = state.selectedNote;
          try {
            // The Host resolves moved notes using their verified previous location.
            const { note: saved } = await gateway.get(scope.sceneId, scope.workspaceId, note.notebookId, note.id);
            if (!canRefreshEditor()) return;
            if (!matchesNoteReference(saved, note)) throw ambiguousNoteError();
            set({
              selectedNote: saved,
              ...(saved.notebookId !== note.notebookId ? { selectedNotebookId: saved.notebookId } : {}),
              ...draftFields(saved),
            });
          } catch (error) {
            if (!canRefreshEditor()) return;
            if ((error as { code?: string } | null)?.code !== "note_not_found") throw error;
            set({
              selectedNote: null, draftTitle: "", draftIcon: "", draftContent: "", draftTags: [],
              error: localizeNotesHostError(error),
            });
          }
        }
      } catch (error) {
        if (current()) set({ error: localizeNotesHostError(error) });
      } finally {
        if (current()) {
          set({ loading: false });
          void get().refreshShortcuts(false);
        }
      }
    },

    async selectNote(summary) {
      if (get().editorLocked || get().pendingNote || get().pendingTag?.invalid) return;
      const scope = operationScope.capture();
      const request = ++noteSelectionSequence;
      const view = editorViewRevision;
      const current = () => scope.isCurrent() && request === noteSelectionSequence;
      const sameView = () => current() && view === editorViewRevision;
      await get().saveEditor(true);
      if (!sameView()) return;
      if (get().dirty || get().editorLocked || get().pendingTag) { set({ loading: false }); return; }
      const editor = editorFingerprint(get());
      set({ loading: true, error: null });
      try {
        const response = await gateway.get(
          scope.sceneId,
          scope.workspaceId,
          summary.notebookId,
          summary.id,
        );
        if (!sameView() || get().editorLocked) return;
        if (get().dirty || get().pendingTag || editorFingerprint(get()) !== editor) {
          set({ error: new Error(t("The editor changed while opening a note. Save your edits and open the link again.")) });
          return;
        }
        const note = response.note;
        if (!matchesNoteReference(note, summary)) {
          set({ error: ambiguousNoteError() });
          return;
        }
        // A sync draft may have appeared while the note was being read.
        const check = get().syncLeaveGuard.current;
        if (check && (!(await check()) || !sameView() || get().editorLocked)) return;
        set({
          selectedNote: note,
          selectedNotebookId: note.notebookId,
          expandedNotebookIds: revealNotebook(get().snapshot.notebooks, note.notebookId, get().expandedNotebookIds),
          expandedNavSections: new Map(get().expandedNavSections).set("Notebooks", true),
          dirty: false,
          preview: true,
          mode: "library",
        });
        shortcuts.remember(note);
        // On mobile the function-area drawer stays open over the editor after
        // selecting a note; close it explicitly because the sidebar's
        // click-to-close only fires for <button>/<a> elements, not the note
        // row's div[role="button"].
        document.dispatchEvent(
          new CustomEvent("zicode:function-area-request", {
            detail: { open: false },
          }),
        );
        get().syncDraftFromNote();
        return note;
      } catch (error) {
        if (sameView()) set({ error: localizeNotesHostError(error) });
      } finally {
        if (current()) set({ loading: false });
      }
    },

    loadBacklinks: createNoteRelationships({ get, set, gateway, capture: operationScope.capture, localize: localizeNotesHostError }),

    async openNote(notebookId, noteId) {
      await get().selectNote({ notebookId, id: noteId, title: "", updatedAt: "" });
    },

    async openWidgetShortcut(kind, location) {
      const scope = operationScope.capture();
      if (location && (kind !== "pinned" || location.workspaceId !== scope.workspaceId || location.sceneId !== scope.sceneId)) return;
      const request = ++widgetShortcutSequence;
      const selection = noteSelectionSequence;
      const current = () =>
        scope.isCurrent() && request === widgetShortcutSequence && selection === noteSelectionSequence;

      if (location) {
        const pinned = await shortcuts.isPinned(location);
        if (!current()) return;
        if (!pinned) {
          notify(t("This pinned note is no longer available."));
          return;
        }
        await get().openNote(location.notebookId, location.id);
        return;
      }

      await get().load();
      if (!current() || get().error) return;
      if (kind === "new") return get().newNote();

      await get().refreshShortcuts(true);
      if (!current()) return;
      const state = get();
      const shortcut = (kind === "pinned" ? state.pinnedNotes : state.recentNotes)[0];
      if (!shortcut) {
        notify(t(kind === "pinned" ? "No pinned notes yet." : "No recent notes yet."));
        return;
      }
      await state.openNote(shortcut.notebookId, shortcut.id);
    },

    resolveRecentNotes: () => get().refreshShortcuts(),
    resolvePinnedNotes: () => get().refreshShortcuts(),
    togglePinned: shortcuts.togglePinned,

    attachmentUrl(note, attachmentId) {
      return gateway.attachmentUrl(sceneId(), workspaceId(), note, attachmentId);
    },

    captureChatExchange: chat?.captureChatExchange ?? (async () => { throw new Error(t("Requires Studio Desktop")); }),

    async updateNotebook(notebookId, title, icon, parentId = null, isDraftCurrent) {
      const normalizedTitle = String(title).trim();
      if (!normalizedTitle) return;
      const scope = operationScope.capture();
      const editingNotebookId = get().editingNotebookId;
      const ownsDraft = () => get().editingNotebookId === editingNotebookId && (isDraftCurrent?.() ?? true);
      set({ loading: true, error: null });
      try {
        await gateway.updateNotebook(scope.sceneId, scope.workspaceId, {
          notebookId,
          title: normalizedTitle,
          icon: String(icon).trim() || DEFAULT_NOTEBOOK_ICON,
          parentId: parentId ?? null,
        });
      } catch (error) {
        if (!scope.isCurrent()) return;
        const friendly = localizeNotesHostError(error);
        if (ownsDraft()) {
          set({ error: friendly, loading: false });
          throw friendly;
        }
        set({ loading: false });
        notify([normalizedTitle, friendly.message].join(" · "));
        return;
      }
      if (!scope.isCurrent()) return;
      const closeEditor = ownsDraft();
      if (closeEditor) set({ editingNotebookId: null });
      await get().load({ preserveSelection: true });
      if (scope.isCurrent()) {
        const message = t("Notebook saved");
        notify(closeEditor ? message : [normalizedTitle, message].join(" · "));
      }
    },

    ...createTrashActions({ get, set, gateway, capture: operationScope.capture, notify, localize: localizeNotesHostError }),

    saveEditor: editorSave.saveEditor,
    ...createEditorConflict({ get, set, gateway, capture: operationScope.capture, waitForSave: editorSave.waitForPending, retain: recovery.retainEditorCopy, notify }),

    async saveIfDirty() {
      if (get().dirty) {
        try {
          await get().saveEditor(true);
        } catch {
          // Preserve the primary action even if the pending save fails.
        }
      }
    },

    markDirty() {
      const saveState = get().saveState === "failed" ? "failed" : "dirty";
      set({ dirty: true, saveDisabled: false, saveState });
      get().scheduleAutosave();
    },

    scheduleAutosave() {
      if (autosaveTimer) clearTimeout(autosaveTimer);
      if (autosavePaused(get())) return;
      autosaveTimer = setTimeout(() => void get().saveEditor(true), AUTOSAVE_DELAY_MS);
    },

    cancelAutosave() {
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
      }
    },

    setQuery(query) {
      set({ query });
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void get().load({ preserveSelection: true }), 180);
    },

    setSortMode(mode) {
      set({ sortMode: mode });
    },

    setMode(mode) {
      set({ mode, newNotebookParentId: null });
    },

    setEditingNotebook(editingNotebookId) {
      const expanded = new Set(get().expandedNotebookIds);
      if (editingNotebookId) expanded.add(editingNotebookId);
      set({ editingNotebookId, expandedNotebookIds: expanded });
    },

    setDraft(patch) {
      if (get().editorLocked) return;
      const corrected = get().error instanceof NoteFieldError &&
        !noteFieldIssue(patch.title ?? get().draftTitle, patch.icon ?? get().draftIcon, patch.content ?? get().draftContent);
      set({
        ...(corrected && { error: null, saveState: "dirty" }),
        draftTitle: patch.title ?? get().draftTitle,
        draftIcon: patch.icon ?? get().draftIcon,
        draftContent: patch.content ?? get().draftContent,
        draftTags: patch.tags ?? get().draftTags,
      });
      get().markDirty();
    },

    setPreview(preview) {
      set({ preview });
    },

    syncDraftFromNote() {
      const note = get().selectedNote;
      if (note) set(draftFields(note));
    },

    reorderNotebook(sourceId, targetId, after = false) {
      const snapshot = get().snapshot;
      const notebooks = reorderNotebooks(snapshot.notebooks, sourceId, targetId, after);
      if (notebooks !== snapshot.notebooks) {
        const ids = notebooks.map(book => book.id);
        set({ snapshot: { ...snapshot, notebooks }, notebookOrder: ids });
        persistOrder(ids);
      }
    },
    toggleNotebookExpanded(id, force) {
      const expanded = new Set(get().expandedNotebookIds);
      const next = typeof force === "boolean" ? force : !expanded.has(id);
      if (next) expanded.add(id);
      else expanded.delete(id);
      set({ expandedNotebookIds: expanded });
    },

    toggleNavSection(title, currentExpanded) {
      const sections = new Map(get().expandedNavSections);
      sections.set(title, !currentExpanded);
      set({ expandedNavSections: sections });
    },

    openMovePopover(note) {
      set({ moveNote: note });
    },

    closeMovePopover() {
      set({ moveNote: null });
    },

    toggleSelectMode() {
      if (get().editorLocked) return;
      const selectMode = !get().selectMode;
      set({ selectMode, selectedNoteIds: selectMode ? get().selectedNoteIds : [] });
    },

    toggleNoteSelected(note) {
      if (get().editorLocked) return;
      const noteId = referenceKey(note);
      const selected = new Set(get().selectedNoteIds);
      if (selected.has(noteId)) selected.delete(noteId);
      else selected.add(noteId);
      set({ selectedNoteIds: [...selected] });
    },

    clearNoteSelection() {
      if (get().editorLocked) return;
      set({ selectedNoteIds: [] });
    },

    setDragTarget(dragTargetId) {
      set({ dragTargetId });
    },

    attachFile: standaloneBuild || options.isolated
      ? async () => { notify(t("Requires Studio Desktop")); }
      : createAttachmentUpload({ get, set, gateway, capture: operationScope.capture, chooseFile, fileToBase64, retain: recovery.retainAttachment, notify, localize: localizeNotesHostError }),

    ...createNoteTransfers({ get, set, gateway, capture: operationScope.capture, notify,
      confirmRestore: options.confirmRestore, localize: localizeNotesHostError, chooseFile, chooseFolder, downloadFile }),

    async setTarget() {
      const nextScene = sceneId(), nextWorkspace = workspaceId();
      if (nextScene === activeScene && nextWorkspace === activeWorkspace) return;
      // Keep the workspace form mounted while resetting scene-specific note state.
      const keepSyncPanel = nextWorkspace === activeWorkspace && get().mode === "sync-settings";
      activeScene = nextScene;
      activeWorkspace = nextWorkspace;
      ordering = orderSession();
      operationScope.invalidate();
      get().invalidateCaptureView();
      recovery.switchTarget();
      shortcuts.reset();
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
      loadSequence += 1;
      get().cancelAutosave();
      set({
        backlinks: [], similarNotes: [], relationshipLoading: false, relationshipError: null, relationshipIncomplete: false,
        mode: keepSyncPanel ? "sync-settings" : "library", editingNotebookId: null, summaryModel: null, capturing: false,
        pendingNote: null, focusTitleOnNextRender: false,
        query: "", selectedTag: null, sourceOnly: false, linkLookup: undefined, ...readNotebookLayout(layoutScope()),
        trash: [], trashLoading: false, trashBusy: false, trashLoaded: false, trashError: null,
        workflowBusy: null, attachmentTarget: null, editorLocked: false, transferBusy: false, restoreError: null, externalImport: null, saveState: "idle", saveDisabled: true,
        selectedNote: null, selectedNotebookId: null, selectedNoteIds: [], selectMode: false, snapshot: { notebooks: [], notes: [], tags: [] },
        dirty: false,
        editorConflict: null,
        project: normalizeProject(options.getProject?.()),
        recentNotes: [],
      });
      await get().load({ preserveSelection: false });
      void get().refreshDrafts();
    },

    setProject(project) {
      set({ project: normalizeProject(project) });
    },

    destroy() {
      recovery.destroy();
      stopDraftLifecycle();
      stopDraftWatch();
      stopRelationshipWatch();
      stopShortcutWatch();
      stopLayoutWatch();
      stopEditorViewWatch();
      operationScope.destroy();
      loadSequence += 1;
      if (searchTimer) clearTimeout(searchTimer);
      if (autosaveTimer) clearTimeout(autosaveTimer);
    },
  }; });

  stopLayoutWatch = store.subscribe((state, previous) => {
    if (state.expandedNotebookIds !== previous.expandedNotebookIds || state.notebookOrder !== previous.notebookOrder)
      writeNotebookLayout(layoutScope(), Array.isArray(ordering.saved) ? [] : state.notebookOrder, state.expandedNotebookIds);
  });
  stopEditorViewWatch = store.subscribe((state, previous) => {
    if (!standaloneBuild) chat?.refreshWhenIdle(state);
    // Returning to the same panel cannot revive a read started before leaving it.
    if (state.mode !== previous.mode || state.pendingNote?.id !== previous.pendingNote?.id) editorViewRevision += 1;
  });
  stopDraftWatch = store.subscribe((state, previous) => recovery.observe(state, previous));
  stopDraftLifecycle = recovery.listen();
  stopShortcutWatch = shortcuts.listen();
  stopRelationshipWatch = watchNoteRelationshipSelection(store);
  return store;
}

export type NotesStore = ReturnType<typeof createNotesStore>;

function normalizeProject(
  project: ProjectInfo | null | undefined,
): ProjectInfo | null {
  if (!project?.id) return null;
  const path = project.path || "";
  const name =
    project.name ||
    path.split(/[\\/]/).filter(Boolean).at(-1) ||
    project.id;
  return { id: project.id, path, name };
}

function draftFields(note: Note) {
  return {
    draftTitle: note.title,
    draftIcon: note.icon || DEFAULT_NOTE_ICON,
    draftContent: note.content,
    draftTags: [...(note.tags || [])],
    editorConflict: null,
  };
}

function ambiguousNoteError() {
  return new Error(t("Could not identify this note safely. Open it from its current notebook."));
}

// The host returns stable English messages for API errors; map the
// user-facing ones to the active locale so the Chinese UI never shows raw
// English sentences.
export function localizeNotesHostError(error: unknown): Error {
  // Preserve field-specific guidance and identity before generic SDK substitutions.
  if (error instanceof NoteFieldError) return error;
  const runtimeClosed = localizeHostError(error);
  if (runtimeClosed !== error) return runtimeClosed;
  if (!(error instanceof Error)) return new Error(String(error));
  if (error.message === "The trash entry changed. Refresh the trash before trying again.") return new Error(t("The trash entry changed. Refresh the trash before trying again."));
  const importError = notesImportError(error);
  if (importError) return importError;
  const code = (error as Error & { code?: string }).code;
  if (code === "payload_too_large" && error.message === "Note exceeds the 1 MiB limit")
    return new NoteSizeError();
  if (code === "storage_unavailable" && error.message === code)
    return Object.assign(new Error(t("Local storage is unavailable. Check your notes before trying again.")), { code });
  if (code === "reference_ambiguous") return ambiguousNoteError();
  if (code === "notebook_order_changed") return new Error(t("Notebook order changed. Reload the notebooks before trying again."));
  if (code === "version_conflict") return Object.assign(new Error(t("This note changed elsewhere. Reload the saved version; your edits will stay in local recovery.")), { code });
  if (code === "permission_denied" && /network/i.test(error.message)) {
    return new Error(
      t(
        "Grant Notes network access in Plugin Manager before capturing a web page",
      ),
    );
  }
  if (code === "quota_exceeded" && /too many notes/i.test(error.message)) {
    return new Error(t("Notes backup contains too many notes"));
  }
  if (code === "invalid_parent") {
    return new Error(
      t("A notebook cannot be nested inside itself or one of its own children"),
    );
  }
  const friendly = friendlyPluginError(error);
  return friendly !== error.message ? new Error(friendly) : error;
}
