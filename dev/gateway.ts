import type { Note, Notebook, TrashEntry } from "../src/notesLogic";
import { matchesNoteReference } from "../src/note-reference";
import type { NotesGatewayLike } from "../src/notesStore";
import type { TrashExpectation } from "../src/trash-actions";

type State = { books: Notebook[]; notes: Note[]; trash: (TrashEntry & { note: Note })[]; order: string[] | null };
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
  if (!response.ok) fail(response.status === 413 ? "payload_too_large" : "storage_unavailable");
  const result = await response.json();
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
function remove(state: State, note: Note) {
  state.notes.splice(state.notes.indexOf(note), 1);
  state.trash.unshift({ note, notebookId: note.notebookId, notebookTitle: book(state, note.notebookId).title,
    deletedAt: now(), deletionTimeKnown: true, trashToken: id() });
}
function take(state: State, notebook: string, key: string, expected?: TrashExpectation) {
  if (!expected || expected.version == null || expected.version === "" || !expected.deletedAt) fail("version_conflict");
  const entry = state.trash.find(row => row.note.id === key && row.notebookId === notebook &&
    row.note.version === expected.version && row.deletedAt === expected.deletedAt && row.trashToken === expected.trashToken);
  if (!entry) fail("version_conflict");
  state.trash.splice(state.trash.indexOf(entry), 1);
  return entry;
}
function validate(title: string) {
  if (!title.trim() || [...title].length > 200) fail("invalid_parameters");
}

export function createGateway(native: boolean, send: typeof fetch = fetch): NotesGatewayLike {
  let memory = seed();
  let tail = Promise.resolve();
  function access<T>(write: boolean, fn: (s: State) => T): Promise<T> {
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
      const result = fn(next);
      if (write) {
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
    validate(params.title);
    const note = { content: "", tags: [], ...params, notebookId, id: id(), version: id(), createdAt: now(), updatedAt: now() };
    state.notes.unshift(note);
    return { note };
  });
  return {
    list: (_, __, filter) => access(false, state => {
      const query = filter.query?.trim().toLocaleLowerCase();
      const notes = state.notes.filter(n => (!filter.notebookId || n.notebookId === filter.notebookId) &&
        (!filter.tag || n.tags.includes(filter.tag)) && (!filter.sourceOnly || !!n.source) &&
        (!query || [n.title, n.content, ...n.tags].join(" ").toLocaleLowerCase().includes(query)));
      return { snapshot: {
        notebooks: state.books.map(b => ({ ...b, noteCount: state.notes.filter(n => n.notebookId === b.id).length })),
        notes: notes.map(({content, ...n}) => ({...n, snippet: content.slice(0, 120)})),
        taggedNotes: state.notes.map(({id,notebookId,title,tags}) => ({id,notebookId,title,tags})),
        tags: [...new Set(state.notes.flatMap(n => n.tags))], notebookOrder: state.order,
      } };
    }),
    get: (_, __, b, n) => access(false, state => ({ note: find(state, b, n) })),
    knowledge: async () => ({ snapshot: { links: [], similar: [] } }),
    createNotebook: (_, __, params) => access(true, state => {
      validate(params.title);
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
      validate(params.title);
      const target = book(state, notebookId);
      let parent = params.parentId;
      while (parent) {
        if (parent === notebookId) fail("invalid_parameters");
        parent = book(state, parent).parentId;
      }
      Object.assign(target, params);
    }),
    deleteNotebook: (_, __, key) => access(true, state => {
      const target = book(state, key);
      for (const note of state.notes.filter(n => n.notebookId === key)) remove(state, note);
      for (const child of state.books) if (child.parentId === key) child.parentId = target.parentId;
      state.books.splice(state.books.indexOf(target), 1);
      state.order = state.order?.filter(k => k !== key) ?? null;
    }),
    create,
    save: (_, __, input) => access(true, state => {
      validate(input.title);
      const note = findForWrite(state, input.notebookId, input.id, input.version);
      // Only a move can change the history used to resolve a recovery link.
      const { previousNotebookIds: _history, ...fields } = input;
      Object.assign(note, fields, { version: id(), updatedAt: now() });
      state.notes = [note, ...state.notes.filter(row => row !== note)];
      return { note };
    }),
    delete: (_, __, note) => access(true, state => remove(state, findForWrite(state, note.notebookId, note.id, note.version))),
    moveNote: (_, __, params) => access(true, state => {
      const note = findForWrite(state, params.notebookId, params.noteId, params.expectedVersion);
      book(state, params.targetNotebookId);
      note.previousNotebookIds = [...new Set([...(note.previousNotebookIds ?? []), note.notebookId])];
      note.notebookId = params.targetNotebookId;
      note.version = id();
      note.updatedAt = now();
    }),
    listTrash: (_, __, b) => access(false, state => ({trash: state.trash.filter(e => !b || e.notebookId === b)})),
    restoreTrash: (_, __, b, n, expected) => access(true, state => {
      const { note, notebookTitle } = take(state, b, n, expected);
      if (!state.books.some(row => row.id === b)) state.books.push({id:b, title:notebookTitle ?? "已恢复"});
      note.version = id();
      state.notes.unshift(note);
      return { note };
    }),
    purgeTrash: (_, __, b, n, expected) => access(true, state => { take(state,b,n,expected); }),
    emptyTrash: (_, __, b) => access(true, state => {
      const count = state.trash.length;
      state.trash = state.trash.filter(e => b && e.notebookId !== b);
      return { emptied: count - state.trash.length };
    }),
    importMarkdown: (scene, ws, b, file, content) => create(scene, ws, b, {title: file.replace(/\.md$/i, ""), content}),
    capture: unsupported, capturePreview: unsupported, summarize: unsupported, uploadAttachment: unsupported,
    attachmentUrl: () => "", exportBackup: unsupported, exportAllBackup: unsupported,
    importBackup: unsupported, importAllBackup: unsupported, rebuild: unsupported,
  };
}
