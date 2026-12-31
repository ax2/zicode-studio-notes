import { getLocale, t } from "@zicode/studio-sdk";
import { editorFingerprint } from "./editor-save";
import { noteFrontmatter, safeFileName, type Note, type Notebook } from "./notesLogic";
import { revealNotebook } from "./notebook-tree";
import { standaloneBuild } from "./standalone-build";
import type { ImportStrategy, NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

function hasVisibleContent(state: NotesState) {
  return state.mode === "library" && !state.externalImport && !state.pendingNote && !state.editorLocked &&
    !!state.selectedNote && !!state.draftContent.trim();
}

export function canExportNote(state: NotesState) {
  return !state.transferBusy && hasVisibleContent(state);
}

// Check the envelope before asking for consent. The host validates the full payload.
function isNotebookExport(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const book = value as Record<string, unknown>;
  return book.schemaVersion === 1 && typeof book.exportedAt === "string" &&
    !!book.notebook && typeof book.notebook === "object" && !Array.isArray(book.notebook) &&
    Array.isArray(book.notes) && Array.isArray(book.attachments);
}

export function createNoteTransfers({
  get,
  set,
  gateway,
  capture,
  notify,
  localize,
  confirmRestore = message => globalThis.confirm(message),
  chooseFile,
  chooseFolder,
  downloadFile,
}: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  gateway: NotesGatewayLike;
  capture(): NotesOperationScope;
  notify(message: string): void;
  localize(error: unknown): Error;
  confirmRestore?(message: string): boolean | Promise<boolean>;
  chooseFile(accept: string): Promise<File | null>;
  chooseFolder(): Promise<File[]>;
  downloadFile(name: string, content: string, type: string): void;
}) {
  async function run(action: (scope: NotesOperationScope) => Promise<void>, kind: "review" | "restore" | "transfer" = "transfer") {
    const scope = capture();
    const state = get();
    if (!scope.isCurrent() || state.transferBusy || state.editorLocked || state.pendingNote) return;
    if ((kind === "review") !== !!state.externalImport) return;
    const target = kind === "restore" ? "restoreError" : "error";
    set({ transferBusy: true, [target]: null });
    try {
      await action(scope);
    } catch (error) {
      if (scope.isCurrent())
        set({
          [target]:
            error instanceof SyntaxError
              ? new Error(t("Notes backup is not valid JSON"))
              : localize(error),
        });
    } finally {
      if (scope.isCurrent()) set({ transferBusy: false });
    }
  }

  async function saved(scope: NotesOperationScope) {
    if (!scope.isCurrent()) return false;
    await get().saveEditor(true);
    if (!scope.isCurrent()) return false;
    if (get().dirty) {
      throw new Error(
        t(
          "Save the current note successfully before importing or exporting. Your edits are still in the editor.",
        ),
      );
    }
    return true;
  }

  // The standalone gateway has no backup endpoints. Keep the desktop file
  // picker, JSON validation and restore flow out of its startup script.
  async function backupUnavailable() {
    notify(t("Full backup and restore require Studio Desktop. You can still export Markdown."));
  }

  async function importBackup(expectAll: boolean, scope: NotesOperationScope) {
    const file = await chooseFile(".zicode-notes,.json");
    if (!file || !scope.isCurrent()) return;
    if (!file.size || file.size > 70 * 1024 * 1024)
      throw new Error(t("Notes backup exceeds the 70 MiB limit"));
    const backup = JSON.parse(await file.text());
    if (!backup || typeof backup !== "object" || Array.isArray(backup))
      throw new SyntaxError("backup must be a JSON object");
    if (!scope.isCurrent()) return;
    const all = expectAll || "notebooks" in backup;
    const books: unknown[] = all ? backup.notebooks : [backup];
    if (backup.schemaVersion !== 1 || !Array.isArray(books) || !books.length ||
        (all && "notebook" in backup) || !books.every(isNotebookExport))
      throw new Error(t("Select a supported ZiCode Notes backup with at least one notebook."));
    const count = books.length;
    const message = t("Restore {count} notebook(s) as independent copies? Existing notebooks will not be overwritten.").replace("{count}", String(count));
    if (!(await confirmRestore(message)) || !(await saved(scope))) return;
    const editor = editorFingerprint(get());
    const notebook = all
      ? (await gateway.importAllBackup(scope.sceneId, scope.workspaceId, backup)).notebooks?.[0]
      : (await gateway.importBackup(scope.sceneId, scope.workspaceId, backup)).notebook;
    if (!scope.isCurrent()) return;
    const preserveEditor = get().dirty || editorFingerprint(get()) !== editor;
    if (!preserveEditor)
      set({ selectedNotebookId: notebook?.id ?? null, selectedNote: null, dirty: false });
    await get().load({ preserveSelection: preserveEditor });
    if (scope.isCurrent())
      notify(t(all ? "All notebooks backup imported" : "Notes backup imported"));
  }

  // Transfers already hold transferBusy. Check the live form when the next view is ready.
  async function showTransferView(scope: NotesOperationScope, patch: Pick<NotesState, "externalImport"> | { mode: "new-notebook" }) {
    if (!scope.isCurrent()) return;
    const check = get().syncLeaveGuard.current;
    if (check && (!(await check()) || !scope.isCurrent())) return;
    set(patch);
  }

  async function previewExternal(scope: NotesOperationScope, file: File) {
    if (!gateway.importExternal || !scope.isCurrent()) return;
    set({ externalImport: null });
    if (!file.size || file.size > 70 * 1024 * 1024)
      throw new Error(t("Import file must be between 1 byte and 70 MiB"));
    const locale = getLocale();
    const report = await gateway.importExternal(scope.sceneId, scope.workspaceId, file);
    const initialTarget = report.updates && report.targetNotebooks ? get().selectedNotebookId ?? undefined : undefined;
    await showTransferView(scope, { externalImport: { source: file, name: file.name, locale, report, initialTarget } });
  }

  async function selectFolder(scope: NotesOperationScope) {
    if (!gateway.importFolder) return;
    const selected = await chooseFolder();
    if (!scope.isCurrent() || !selected.length) return;
    set({ externalImport: null });
    // Never silently discard traversal segments as if they were hidden directories.
    if (selected.some(file => !file.webkitRelativePath ||
        file.webkitRelativePath.split("/").some(part => !part || part === "." || part === "..")))
      throw new Error(t("The library is damaged or has an invalid notebook structure."));
    const files = selected.filter((file) =>
      !file.webkitRelativePath.split("/").slice(1).some((part) => part.startsWith(".")),
    );
    if (!files.length || files.length > 4_096 || files.reduce((size, file) => size + file.size, 0) > 64 * 1024 * 1024)
      throw new Error(t("Import folder must contain 1 to 4,096 files within 64 MiB"));
    const name = files[0].webkitRelativePath.split("/")[0];
    const locale = getLocale();
    const report = await gateway.importFolder(scope.sceneId, scope.workspaceId, files);
    await showTransferView(scope, { externalImport: { source: files, name, locale, report } });
  }

  async function commitExternal(scope: NotesOperationScope, targetNotebookId?: string, strategy?: ImportStrategy) {
    const selection = get().externalImport;
    if (!selection) return;
    if (strategy && strategy !== "skip" && !selection.report.updates) return;
    if (strategy === "skip" && (targetNotebookId || selection.report.duplicateReviewIncomplete || selection.report.ambiguousLinks ||
        !selection.report.preview.some(book => book.conflicts?.length))) return;
    if (targetNotebookId && (Array.isArray(selection.source) ||
        !selection.report.targetNotebooks?.some(({ id }) => id === targetNotebookId))) {
      throw new Error(t("The import destination is no longer available"));
    }
    if (!(await saved(scope))) return;
    const editor = editorFingerprint(get());
    const duplicateStrategy: [] | [ImportStrategy] = strategy ? [strategy] : [];
    const response: { notebooks?: Notebook[]; note?: Note; skippedNotes?: number } | undefined = Array.isArray(selection.source)
      ? await gateway.importFolder?.(scope.sceneId, scope.workspaceId, selection.source, selection.report.digest, ...duplicateStrategy)
      : await gateway.importExternal?.(scope.sceneId, scope.workspaceId, selection.source, selection.report.digest, targetNotebookId, ...duplicateStrategy);
    if (!response) return;
    if (!scope.isCurrent()) return;
    const editorChanged = get().dirty || editorFingerprint(get()) !== editor;
    const preserveEditor = editorChanged || !(response.note || response.notebooks?.length);
    set({ externalImport: null });
    if (!preserveEditor) {
      const id = response.note?.notebookId ?? response.notebooks?.[0]?.id;
      const opened = get().isolated ? response.note : undefined;
      set({
        selectedNotebookId: id ?? null,
        ...(get().isolated && id && {
          mode: "library", query: "", selectedTag: null, sourceOnly: false, preview: true,
          expandedNotebookIds: revealNotebook(
            [...get().snapshot.notebooks, ...(response.notebooks ?? [])], id, get().expandedNotebookIds,
          ),
          expandedNavSections: new Map(get().expandedNavSections).set("Notebooks", true),
        }),
        selectedNote: opened ?? null,
        dirty: false,
      });
      if (opened) get().syncDraftFromNote();
    }
    await get().load({ preserveSelection: preserveEditor || !!(get().isolated && response.note),
      refreshOpenNote: preserveEditor && !editorChanged && (strategy === "merge" || strategy === "overwrite") ? "import" : false,
    });
    if (scope.isCurrent()) {
      notify(response.skippedNotes
        ? `${t("Conflicting notes skipped")} · ${response.skippedNotes}`
        : t(response.note ? "Note imported" : "Notebooks imported"));
    }
  }

  async function exportBackup(all: boolean, scope: NotesOperationScope) {
    if (!(await saved(scope))) return;
    const notebook = get().snapshot.notebooks.find((row) => row.id === get().selectedNotebookId);
    if (!all && !notebook) {
      notify(t("Select a notebook first"));
      return;
    }
    const editor = editorFingerprint(get());
    let response: { backup: unknown };
    let filename: string;
    if (all) {
      response = await gateway.exportAllBackup(scope.sceneId, scope.workspaceId);
      filename = `zicode-notes-all-${scope.workspaceId.slice(0, 8)}.zicode-notes`;
    } else {
      if (!notebook) return;
      response = await gateway.exportBackup(scope.sceneId, scope.workspaceId, notebook.id);
      filename = `${safeFileName(notebook.title)}.zicode-notes`;
    }
    if (!scope.isCurrent()) return;
    if (get().dirty || editorFingerprint(get()) !== editor)
      throw new Error(t("The editor changed during export. Save your edits and export again."));
    downloadFile(filename, JSON.stringify(response.backup, null, 2), "application/json");
    notify(t(all ? "All notebooks backup exported" : "Readable backup exported"));
  }

  async function exportNote(destination: "download" | "clipboard") {
    const initial = get();
    if (!canExportNote(initial)) return;
    await run(async scope => {
      const current = () => {
        const state = get();
        return scope.isCurrent() && hasVisibleContent(state) && !state.dirty &&
          state.selectedNote?.id === initial.selectedNote?.id &&
          state.selectedNote?.notebookId === initial.selectedNote?.notebookId &&
          state.draftContent === initial.draftContent;
      };
      if (!(await saved(scope)) || !current()) return;
      const state = get();
      const note = state.selectedNote!;
      const title = state.draftTitle.trim() || note.title || "note";
      const content = noteFrontmatter(title, state.draftTags, note.source?.url) + state.draftContent;
      if (destination === "download") {
        downloadFile(`${safeFileName(title)}.md`, content, "text/markdown");
        return;
      }
      const unchanged = () => current() && get().draftTitle === state.draftTitle &&
        get().draftTags === state.draftTags;
      try {
        await navigator.clipboard.writeText(content);
      } catch {
        if (unchanged()) throw new Error(t("Could not copy Markdown. Check clipboard access and try again."));
        return;
      }
      if (unchanged()) notify(t("Copied"));
    });
  }

  return {
    selectExternalImport: (kind?: "document" | "evernote" | "markdown") => run(async (scope) => {
      const accept = kind === "markdown" ? ".md,.markdown" : kind === "document" ? ".txt,.html,.htm" : kind === "evernote" ? ".enex" : ".jex,.enex,.html,.htm,.txt,.md,.markdown";
      const file = await chooseFile(get().isolated ? accept : ".jex,.enex,.html,.htm,.txt,.md,.markdown,.zicode-notes");
      if (file) await previewExternal(scope, file);
    }),
    openAssociatedFile: (file: File) => run((scope) => previewExternal(scope, file)),
    selectFolderImport: () => run(selectFolder),
    refreshExternalImport: () => run(async scope => {
      const selection = get().externalImport;
      if (!selection) return;
      const { source } = selection;
      const locale = getLocale();
      const report = Array.isArray(source)
        ? await gateway.importFolder?.(scope.sceneId, scope.workspaceId, source)
        : await gateway.importExternal?.(scope.sceneId, scope.workspaceId, source);
      if (report && scope.isCurrent() && selection === get().externalImport)
        set({ externalImport: { ...selection, locale, report } });
    }, "review"),
    commitExternalImport: (targetNotebookId?: string, strategy?: ImportStrategy) => run((scope) => commitExternal(scope, targetNotebookId, strategy), "review"),
    cancelExternalImport: () => {
      if (!get().transferBusy && get().externalImport) set({ externalImport: null, error: null });
    },
    importBackup: standaloneBuild ? backupUnavailable : () => run((scope) => importBackup(false, scope), "restore"),
    importAllBackup: standaloneBuild ? backupUnavailable : () => run((scope) => importBackup(true, scope), "restore"),
    exportBackup: standaloneBuild ? backupUnavailable : () => run((scope) => exportBackup(false, scope)),
    exportAllBackup: standaloneBuild ? backupUnavailable : () => run((scope) => exportBackup(true, scope)),
    importMarkdown: () =>
      run(async (scope) => {
        const notebookId = get().selectedNotebookId;
        if (!notebookId) {
          await showTransferView(scope, { mode: "new-notebook" });
          return;
        }
        const file = await chooseFile(".md,.markdown");
        if (!file || !scope.isCurrent()) return;
        const { readMarkdownFile } = await import("./read-markdown-file").catch(() => {
          throw new Error(t("Could not load the import tools. Select the file or folder again. Before reloading, save your changes and export any in-memory notes."));
        });
        if (!scope.isCurrent()) return;
        const content = await readMarkdownFile(file);
        if (!(await saved(scope))) return;
        const editor = editorFingerprint(get());
        const response = await gateway.importMarkdown(
          scope.sceneId,
          scope.workspaceId,
          notebookId,
          file.name,
          content,
        );
        if (!scope.isCurrent()) return;
        if (!get().dirty && editorFingerprint(get()) === editor) {
          set({
            selectedNote: response.note,
            selectedNotebookId: notebookId,
            dirty: false,
            preview: true,
          });
          get().syncDraftFromNote();
        }
        await get().load();
        if (scope.isCurrent()) notify(t("Markdown imported"));
      }),
    downloadNote: () => exportNote("download"),
    copyNote: () => exportNote("clipboard"),
  };
}
