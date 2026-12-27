import { t } from "@zicode/studio-sdk";
import type { Note, Notebook, NoteSummary, TrashEntry } from "../src/notesLogic";
import { matchesNoteReference } from "../src/note-reference";
import { matchingExcerpt } from "../src/note-search";
import { iconIssue, NoteSizeError, textPrefix } from "../src/note-text";
import { checkNoteFileSize } from "./note-file-size";
import { tagListError } from "../src/note-tags";
import { notebookSubtreeIds } from "../src/notebook-tree";
import type { NotesGatewayLike } from "../src/notesStore";
import type { TrashExpectation } from "../src/trash-actions";
import { readStudioMarkdown } from "./studio-markdown";

async function loadImportTools() {
  try {
    return await import("./library/import-tools");
  } catch {
    // Reloading automatically would discard the standalone in-memory library.
    throw new Error(t("Could not load the import tools. Select the file or folder again. Before reloading, save your changes and export any in-memory notes."));
  }
}

type State = {
  books: Notebook[];
  deletedBooks?: Notebook[];
  notes: Note[];
  trash: (TrashEntry & { note: Note })[];
  order: string[] | null;
};
type Snapshot = { revision: number; state: State | null };
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
function fail(code: string): never { throw Object.assign(new Error(code), { code }); }
function seed(): State {
  const book = { id: id(), title: "示例笔记本", icon: "📘" };
  return { books: [book], order: null, trash: [], notes: [{
    id: id(), notebookId: book.id, title: "欢迎使用备忘", icon: "📝", tags: ["示例"],
    content: "# 独立调试\n\n在这里编辑 **Markdown**，也可以新建笔记本、搜索标签或恢复回收站里的笔记。\n\n- [ ] 新建一条笔记\n- [ ] 切换到预览\n",
    createdAt: now(), updatedAt: now(), version: id(),
  }] };
}

async function request<T>(send: typeof fetch, command: unknown): Promise<T> {
  const response = await send("/__studio/notes", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
  });
  if (response.status === 413)
    throw Object.assign(new Error(t("The development library must fit in a 4 MiB request. Reduce the total size of the test data.")), { code: "payload_too_large" });
  if (!response.ok) fail("storage_unavailable");
  const result = await response.json();
  if (result.error === "payload_too_large") throw new NoteSizeError();
  if (result.error) fail(result.error);
  return result.data;
}

function book(state: State, key: string) {
  return state.books.find(b => b.id === key) ?? fail("notebook_not_found");
}
function find(state: State, notebook: string, key: string) {
  const exact = state.notes.find(n => n.id === key && n.notebookId === notebook);
  if (exact) return exact;
  const reference = { notebookId: notebook, id: key };
  const moved = state.notes.filter(n => matchesNoteReference(n, reference));
  if (moved.length > 1) fail("reference_ambiguous");
  return moved[0] ?? fail("note_not_found");
}
function findForWrite(state: State, notebook: string, key: string, version: Note["version"]) {
  const note = find(state, notebook, key);
  // A recovered draft may lack a base version. Never treat it as an unconditional write.
  if (note.notebookId !== notebook || version === undefined || note.version !== version) fail("version_conflict");
  return note;
}
function trashEntry(note: Note, notebookTitle: string) {
  return { note, notebookId: note.notebookId, notebookTitle, deletedAt: now(), deletionTimeKnown: true, trashToken: id() };
}
// Keep just one copy of each missing notebook still needed by a trash entry.
function pruneDeletedBooks(state: State) {
  if (!state.deletedBooks) return;
  const live = new Set(state.books.map(b => b.id));
  const deleted = new Map(state.deletedBooks.map(b => [b.id, b]));
  const needed = new Set(state.trash.map(entry => entry.notebookId));
  for (const key of needed) {
    const parent = deleted.get(key)?.parentId;
    if (parent && !live.has(key)) needed.add(parent);
  }
  state.deletedBooks = state.deletedBooks.filter(b => needed.has(b.id) && !live.has(b.id));
  if (!state.deletedBooks.length) delete state.deletedBooks;
}
function restoreNotebook(state: State, notebookId: string, title?: string) {
  const live = new Set(state.books.map(b => b.id));
  const deleted = new Map(state.deletedBooks?.map(b => [b.id, b]));
  const path: Notebook[] = [];
  let key: string | null | undefined = notebookId;
  while (key && !live.has(key)) {
    const saved = deleted.get(key);
    if (!saved) {
      // Older snapshots only recorded the title on the trashed note.
      if (path.length) fail("invalid_parameters");
      path.push({ id: key, title: title ?? "已恢复" });
      break;
    }
    deleted.delete(key);
    path.push(saved);
    key = saved.parentId;
  }
  state.books.push(...path.reverse());
  pruneDeletedBooks(state);
}
function take(state: State, notebook: string, key: string, expected?: TrashExpectation) {
  if (!expected || expected.version == null || expected.version === "" || !expected.deletedAt) fail("version_conflict");
  const entry = state.trash.find(row => row.note.id === key && row.notebookId === notebook &&
    row.note.version === expected.version && row.deletedAt === expected.deletedAt && row.trashToken === expected.trashToken);
  if (!entry) fail("version_conflict");
  state.trash.splice(state.trash.indexOf(entry), 1);
  return entry;
}
function validate(title: string, icon?: string) {
  if (!title.trim() || [...title].length > 200) fail("invalid_parameters");
  const issue = iconIssue(icon);
  if (issue) throw new Error(issue);
}

export function createGateway(native: boolean, send: typeof fetch = fetch): NotesGatewayLike {
  let memory = seed();
  let tail = Promise.resolve();
  function access<T>(write: boolean | ((result: T) => boolean), fn: (s: State) => T | Promise<T>): Promise<T> {
    const run = tail.then(async () => {
      const { revision, state }: Snapshot = native ? await request(send, { kind: "read" }) : { revision: 0, state: memory };
      let next = structuredClone(state ?? memory);
      if (native && !write && state === null) {
        // Two first-time readers can both see the empty sandbox. Only the
        // successful seed owns the ids that future reads and edits must use.
        try {
          await request(send, { kind: "commit", revision, state: next });
        } catch (error) {
          if ((error as { code?: string })?.code !== "version_conflict") throw error;
          const current = await request<Snapshot>(send, { kind: "read" });
          if (!current.state) throw error;
          next = current.state;
        }
      }
      const result = await fn(next);
      if (typeof write === "function" ? write(result) : write) {
        if (native) await request(send, { kind: "commit", revision, state: next });
        else memory = next;
      }
      return structuredClone(result);
    });
    tail = run.then(() => {}, () => {});
    return run;
  }
  const unsupported = async () => { throw new Error("此功能需要 Studio 桌面端 / Requires Studio Desktop"); };
  const create: NotesGatewayLike["create"] = (_, __, notebookId, params) => access(true, state => {
    book(state, notebookId);
    validate(params.title, params.icon);
    const tagError = tagListError(params.tags ?? []);
    if (tagError) throw new Error(tagError);
    const note = { content: "", tags: [], ...params, notebookId, id: id(), version: id(), createdAt: now(), updatedAt: now() };
    checkNoteFileSize(note);
    state.notes.unshift(note);
    return { note };
  });
  return {
    list: (_, __, filter) => access(false, state => {
      const query = filter.query?.trim().toLowerCase();
      const notes: NoteSummary[] = [];
      const linkTargets = state.notes.map(({ content, ...note }) => {
        const summary = { ...note, snippet: textPrefix(content, 120) };
        if ((!filter.notebookId || note.notebookId === filter.notebookId) &&
          (!filter.tag || note.tags.includes(filter.tag)) && (!filter.sourceOnly || note.source) &&
          (!query || [note.title, content, ...note.tags].join(" ").toLowerCase().includes(query))) {
          const snippet = query ? matchingExcerpt(content, query) : undefined;
          notes.push(snippet === undefined ? summary : { ...note, snippet });
        }
        return summary;
      });
      return { snapshot: {
        notebooks: state.books.map(b => ({ ...b, noteCount: state.notes.filter(n => n.notebookId === b.id).length })),
        notes, linkTargets, taggedNotes: linkTargets,
        tags: [...new Set(state.notes.flatMap(n => n.tags))], notebookOrder: state.order,
      } };
    }),
    get: (_, __, b, n) => access(false, state => ({ note: find(state, b, n) })),
    knowledge: async () => ({ snapshot: { links: [], similar: [] } }),
    createNotebook: (_, __, params) => access(true, state => {
      validate(params.title, params.icon);
      if (params.parentId) book(state, params.parentId);
      const notebook = { ...params, id: id() };
      state.books.push(notebook);
      return { notebook };
    }),
    saveNotebookOrder: (_, __, expected, order) => access(true, state => {
      if (JSON.stringify(expected) !== JSON.stringify(state.order)) fail("notebook_order_changed");
      state.order = order;
    }),
    updateNotebook: (_, __, {notebookId, ...params}) => access(true, state => {
      validate(params.title, params.icon);
      const target = book(state, notebookId);
      if (params.parentId) {
        book(state, params.parentId);
        if (notebookSubtreeIds(state.books, notebookId).has(params.parentId)) fail("invalid_parameters");
      }
      Object.assign(target, params);
    }),
    deleteNotebook: (_, __, key) => access(true, state => {
      book(state, key);
      const affected = notebookSubtreeIds(state.books, key);
      const removed = state.books.filter(b => affected.has(b.id));
      const titles = new Map(removed.map(b => [b.id, b.title]));
      const entries = state.notes.filter(n => affected.has(n.notebookId)).map(n => trashEntry(n, titles.get(n.notebookId)!));
      state.trash = [...entries, ...state.trash];
      state.notes = state.notes.filter(n => !affected.has(n.notebookId));
      state.deletedBooks = [...(state.deletedBooks ?? []), ...removed];
      state.books = state.books.filter(b => !affected.has(b.id));
      state.order = state.order?.filter(k => !affected.has(k)) ?? null;
      pruneDeletedBooks(state);
    }),
    create,
    save: (_, __, input) => access(true, state => {
      validate(input.title, input.icon);
      const tagError = tagListError(input.tags ?? []);
      if (tagError) throw new Error(tagError);
      const note = findForWrite(state, input.notebookId, input.id, input.version);
      // Only a move can change the history used to resolve a recovery link.
      const { previousNotebookIds: _history, ...fields } = input;
      Object.assign(note, fields, { version: id(), updatedAt: now() });
      checkNoteFileSize(note);
      state.notes = [note, ...state.notes.filter(row => row !== note)];
      return { note };
    }),
    delete: (_, __, note) => access(true, state => {
      const current = findForWrite(state, note.notebookId, note.id, note.version);
      state.notes.splice(state.notes.indexOf(current), 1);
      state.trash.unshift(trashEntry(current, book(state, current.notebookId).title));
    }),
    moveNote: (_, __, params) => access(true, state => {
      const note = findForWrite(state, params.notebookId, params.noteId, params.expectedVersion);
      book(state, params.targetNotebookId);
      note.previousNotebookIds = [...new Set([...(note.previousNotebookIds ?? []), note.notebookId])];
      note.notebookId = params.targetNotebookId;
      note.version = id();
      note.updatedAt = now();
      checkNoteFileSize(note);
    }),
    listTrash: (_, __, b) => access(false, state => ({trash: state.trash.filter(e => !b || e.notebookId === b)})),
    restoreTrash: (_, __, b, n, expected) => access(true, state => {
      const { note, notebookTitle } = take(state, b, n, expected);
      restoreNotebook(state, b, notebookTitle);
      note.version = id();
      state.notes.unshift(note);
      return { note };
    }),
    purgeTrash: (_, __, b, n, expected) => access(true, state => {
      take(state,b,n,expected);
      pruneDeletedBooks(state);
    }),
    emptyTrash: (_, __, b) => access(true, state => {
      const count = state.trash.length;
      state.trash = state.trash.filter(e => b && e.notebookId !== b);
      pruneDeletedBooks(state);
      return { emptied: count - state.trash.length };
    }),
    importMarkdown: (scene, ws, b, file, content) => create(scene, ws, b, readStudioMarkdown(file, content)),
    importExternal: async (_, __, file, digest, target, strategy) => {
      const { hasImports, importLibrary, readExternal } = await loadImportTools();
      const library = await readExternal(file);
      return access(hasImports, state => importLibrary(state, library, digest, strategy, target));
    },
    importFolder: async (_, __, files, digest, strategy) => {
      const { hasImports, importLibrary, readFolder } = await loadImportTools();
      const library = await readFolder(files);
      return access(hasImports, state => importLibrary(state, library, digest, strategy));
    },
    capture: unsupported, capturePreview: unsupported, summarize: unsupported, uploadAttachment: unsupported,
    attachmentUrl: () => "", exportBackup: unsupported, exportAllBackup: unsupported,
    importBackup: unsupported, importAllBackup: unsupported, rebuild: unsupported,
  };
}
