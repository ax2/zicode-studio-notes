import { t } from "@zicode/studio-sdk";
import { exceedsByteLimit, maxNoteBytes } from "./note-text";
import { wikilinkMarkdown } from "./note-links";
import { renderNoteMarkdown } from "./note-markdown";
import { type AttachmentEditor, appendAttachment } from "./attachment-uploads";
import { draftScope, type NoteDraft, type NoteDraftRepository, replaceDraft } from "./draft-repository";
import { createDraftCopySaver, editorMatchesDraft } from "./draft-copy-save";
import type { EditorTransitionGuard } from "./editor-transition";
import { matchesNoteReference } from "./note-reference";
import { noteFrontmatter, safeFileName } from "./notesLogic";
import type { NotesGatewayLike, NotesState } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

export interface NoteRecoveryState {
  recoveryDrafts: NoteDraft[];
  recoveryError: string | null;
  recoveryPending: boolean;
  recoveryBusy: boolean;
  editorCopyPaused: boolean;
  draftRowKey(id: string): string;
  refreshDrafts(): Promise<void>;
  recoverDraft(id: string, asCopy?: boolean): Promise<void>;
  discardDraft(id: string, revision?: string): Promise<void>;
  downloadDraft(id: string): void;
  receiveIncomingDraft(input: { title: string; content: string }, isCurrent: () => boolean, verify?: () => Promise<void>): Promise<void>;
  updateIncomingDraft(id: string, patch: { title?: string; content?: string }): void;
  saveIncomingDraft(id: string, notebookId: string): Promise<void>;
  acknowledgeDraftSave(id: string): Promise<void>;
}
function attachmentPaths(content: string) {
  // Match the same links and images that Notes preview makes available.
  const attachments = /<(?:a href|img src)="(\/attachments\/[^"]+)"/g;
  // The preview also protects fenced examples nested in blockquotes.
  const rendered = renderNoteMarkdown(wikilinkMarkdown(content));
  return new Set(Array.from(rendered.matchAll(attachments), match => match[1]));
}
function hasAttachment(paths: Set<string>, markdown: string): boolean {
  const target = attachmentPaths(markdown).values().next().value;
  return !!target && paths.has(target);
}

export function createNoteDraftRecovery({
  get,
  set,
  capture,
  repository,
  guard,
  gateway,
  download,
  notify,
}: {
  get(): NotesState;
  set(patch: Partial<NotesState>): void;
  capture(): NotesOperationScope;
  repository: NoteDraftRepository;
  guard: EditorTransitionGuard;
  gateway: NotesGatewayLike;
  download(name: string, content: string, type: string): void;
  notify(message: string): void;
}) {
  const randomId = () =>
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  const writer = randomId();
  function incoming(scope: string, { title, content }: { title: string; content: string }): NoteDraft {
    const id = JSON.stringify([scope, writer, "incoming", randomId()]);
    return {
      incoming: true, id, revision: randomId(), scope, updatedAt: new Date().toISOString(),
      note: { id, notebookId: "", title, content: "", tags: [] },
      title, icon: "📝", content, tags: [],
    };
  }
  let owner = capture();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue = Promise.resolve();
  let readSequence = 0;
  let queuedWrites = 0;
  const memory = new Map<string, NoteDraft>();
  const pending = new Map<string, NoteDraft>();
  // Keep the last durable revision across keystrokes and queued writes.
  // A new local conflict copy has no stored revision until its first write.
  const incomingEdits = new Map<string, { base: string | null; unconfirmed?: string }>();
  const rowKeys = new Map<string, string>();
  const draftRowKey = (id: string) => rowKeys.get(id) ?? id;
  const restored = new Map<string, NoteDraft[]>();
  function rememberSource(id: string, draft: NoteDraft) {
    restored.set(id, [...(restored.get(id) ?? []).filter((item) => item.id !== draft.id), draft]);
  }
  function openedDraft(state: NotesState, id: string) {
    const source = restored.get(id)?.filter(item => !item.attachmentMarkdown).at(-1);
    if (!source) return;
    // Acknowledgement or a save attempt may have changed the revision.
    return state.recoveryDrafts.find(item => item.id === source.id && item.scope === source.scope);
  }
  const idFor = (state: NotesState) =>
    JSON.stringify([
      draftScope(owner),
      writer,
      state.selectedNote?.notebookId,
      state.selectedNote?.id,
    ]);
  const failure = () => {
    if (!disposed)
      set({
        recoveryError: t(
          "Local note recovery could not be updated. Keep the editor open or download your draft; retry when storage is available.",
        ),
      });
  };
  function enqueue(action: () => Promise<void>) {
    queue = queue.then(action).catch(failure);
    return queue;
  }
  function show(records: NoteDraft[] = get().recoveryDrafts) {
    if (disposed) return;
    const scope = draftScope(owner);
    const merged = new Map(
      records.filter((draft) => draft.scope === scope).map((draft) => [draft.id, draft]),
    );
    for (const draft of memory.values()) if (draft.scope === scope) merged.set(draft.id, draft);
    set({
      recoveryDrafts: [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    });
  }
  function remember(state: NotesState) {
    if (!state.dirty || !state.selectedNote || !owner.workspaceId) return;
    const id = idFor(state);
    const previous = memory.get(id);
    const source = previous ? undefined : openedDraft(state, id);
    // Opening an existing draft alone must not introduce a second, unmarked
    // way to save the same copy. Fork locally only after a real edit.
    if (source && source.note.version === state.selectedNote.version && editorMatchesDraft(state, source)) return;
    const draft: NoteDraft = {
      id,
      // Typing and closing the editor cannot confirm an uncertain create request.
      saveAttemptNotebookId: (previous ?? source)?.saveAttemptNotebookId,
      revision: randomId(),
      scope: draftScope(owner),
      updatedAt: new Date().toISOString(),
      note: structuredClone(state.selectedNote),
      title: state.draftTitle,
      icon: state.draftIcon,
      content: state.draftContent,
      tags: [...state.draftTags],
    };
    memory.set(draft.id, draft);
    pending.set(draft.id, draft);
    set({ recoveryPending: true });
    show();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 250);
  }
  // Before a workspace switch the owner still points at the originating workspace.
  let newNoteWrite: { inputId: symbol; draftId: string } | undefined;
  async function retainNewNote() {
    const input = get().pendingNote;
    if (!input || !(input.title || input.content) || !owner.workspaceId) return false;
    const prior = newNoteWrite?.inputId === input.id ? memory.get(newNoteWrite.draftId) : undefined;
    // Retrying a failed write reuses its identity, even if the user corrected the text.
    const draft = prior
      ? { ...prior, title: input.title, content: input.content, revision: randomId(), updatedAt: new Date().toISOString() }
      : incoming(draftScope(owner), input);
    const write = { inputId: input.id, draftId: draft.id };
    newNoteWrite = write;
    if (!incomingEdits.has(draft.id)) incomingEdits.set(draft.id, { base: prior?.revision ?? null });
    memory.set(draft.id, draft);
    pending.set(draft.id, draft);
    set({ recoveryPending: true });
    await flush();
    show();
    return !pending.has(write.draftId) && !incomingEdits.has(write.draftId);
  }
  async function persistPending(draft: NoteDraft) {
    const edit = incomingEdits.get(draft.id);
    if (!edit) {
      await repository.put(draft);
      return true;
    }
    const separate = edit.base === null;
    if (edit.unconfirmed) {
      // A failed write may have committed. Reconcile its exact revision before
      // retrying, including when the user has continued typing since the error.
      const { drafts, unreadable } = await repository.list(draft.scope);
      const stored = drafts.find(item => item.id === draft.id && item.scope === draft.scope);
      if (!stored && unreadable) throw new Error("Draft storage unavailable");
      if (stored?.revision === edit.unconfirmed) edit.base = stored.revision;
      else if (separate && stored) return false;
      edit.unconfirmed = undefined;
    }
    try {
      if (edit.base === null) {
        await repository.put(draft);
      } else if (edit.base !== draft.revision && !await replaceDraft(repository, draft, edit.base)) {
        return false;
      }
    } catch (error) {
      edit.unconfirmed = draft.revision;
      throw error;
    }
    const live = memory.get(draft.id);
    if (live?.revision === draft.revision) incomingEdits.delete(draft.id);
    else edit.base = draft.revision;
    if (separate && rowKeys.has(draft.id) && live && !disposed && draft.scope === draftScope(owner)) {
      notify(t("Another window changed or removed the draft. Your edits were saved as a separate local draft."));
    }
    return true;
  }
  function separateIncoming(draft: NoteDraft) {
    const id = JSON.stringify([draft.scope, writer, "incoming", randomId()]);
    const copy = { ...draft, id, note: { ...draft.note, id }, revision: randomId() };
    // Keep the focused textarea mounted when its storage id changes.
    if (newNoteWrite?.draftId === draft.id) newNoteWrite.draftId = id;
    rowKeys.set(id, draftRowKey(draft.id));
    rowKeys.set(draft.id, randomId());
    incomingEdits.delete(draft.id);
    incomingEdits.set(id, { base: null });
    memory.delete(draft.id);
    memory.set(id, copy);
    if (!disposed && draft.scope === draftScope(owner)) {
      readSequence++;
      show(get().recoveryDrafts.filter(item => item.id !== draft.id));
    }
    return copy;
  }
  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const batch = [...pending.values()];
    pending.clear();
    queuedWrites += batch.length;
    return enqueue(async () => {
      let failed = false;
      for (let draft of batch) {
        try {
          if (!await persistPending(draft) && memory.get(draft.id)?.revision === draft.revision) {
            draft = separateIncoming(draft);
            await persistPending(draft);
          }
        } catch {
          failed = true;
          if (memory.get(draft.id)?.revision === draft.revision && !pending.has(draft.id))
            pending.set(draft.id, draft);
          failure();
        }
        queuedWrites -= 1;
      }
      if (!disposed)
        set({
          recoveryPending: pending.size + queuedWrites > 0,
          ...(!failed && pending.size + queuedWrites === 0 ? { recoveryError: null } : {}),
        });
    });
  }
  function forget(draft: NoteDraft) {
    const live = memory.get(draft.id);
    if (live && live.revision !== draft.revision) return Promise.resolve();
    const hadPendingWrite = pending.get(draft.id)?.revision === draft.revision;
    readSequence += 1;
    pending.delete(draft.id);
    memory.delete(draft.id);
    set({
      recoveryDrafts: get().recoveryDrafts.filter((item) => item.id !== draft.id),
      recoveryPending: pending.size + queuedWrites > 0,
    });
    return enqueue(async () => {
      try {
        // A pending edit has a new revision. Persist it before the conditional
        // deletion so the previous stored revision cannot reappear.
        if (hadPendingWrite) await persistPending(draft);
        await repository.remove(draft.id, draft.revision);
        incomingEdits.delete(draft.id);
      } catch {
        const current = get().recoveryDrafts.find((item) => item.id === draft.id);
        if (!memory.has(draft.id) && (!current || current.revision === draft.revision)) {
          memory.set(draft.id, draft);
          if (hadPendingWrite && !pending.has(draft.id)) pending.set(draft.id, draft);
          show();
          if (!disposed) set({ recoveryPending: pending.size + queuedWrites > 0 });
        }
        failure();
      }
    });
  }
  async function changeAttempt(draft: NoteDraft, next: NoteDraft) {
    const scope = capture();
    const changed = await replaceDraft(repository, next, draft.revision);
    if (!scope.isCurrent()) return false;
    if (!changed) {
      // A stale in-memory copy must not mask the newer stored draft on refresh.
      if (memory.get(draft.id)?.revision === draft.revision) memory.delete(draft.id);
      readSequence++;
      set({
        recoveryDrafts: get().recoveryDrafts.filter(item => item.id !== draft.id || item.revision !== draft.revision),
        recoveryError: t("This draft changed or was removed in another window. Refresh local recovery and check the destination notebook."),
      });
    }
    return changed;
  }
  const saveCopy = createDraftCopySaver({ get, set, capture, gateway, notify, forget,
    async retireEditor(state) {
      const own = memory.get(idFor(state));
      if (own) await forget(own);
    },
    async prepare(draft, notebookId) {
      await flush();
      const live = get().recoveryDrafts.find((item) => item.id === draft.id);
      if (get().recoveryPending || live?.revision !== draft.revision || live.saveAttemptNotebookId || live.scope !== draftScope(capture())) throw new Error("Draft changed or storage unavailable");
      const marked = { ...draft, saveAttemptNotebookId: notebookId, revision: randomId() };
      // Store the attempt before creating a note: a lost response must not replay it.
      if (!await changeAttempt(draft, marked)) return null;
      memory.set(marked.id, marked); show();
      return marked;
    },
  });
  const actions: NoteRecoveryState = {
    draftRowKey,
    recoveryDrafts: [],
    recoveryError: null,
    recoveryPending: false,
    recoveryBusy: false,
    editorCopyPaused: false,
    async refreshDrafts() {
      const scope = capture();
      const key = draftScope(scope);
      // Snapshot before flushing so later typing or queued writes always win.
      const cached = [...memory.values()].filter(item => item.scope === key);
      await flush();
      if (disposed || !scope.isCurrent()) return;
      const sequence = ++readSequence;
      try {
        const result = await repository.list(key);
        if (!disposed && scope.isCurrent() && sequence === readSequence) {
          // A peer may have saved, marked or discarded a retained conflict copy.
          if (!result.unreadable && !result.migrationPending) {
            const state = get();
            const active = state.dirty && idFor(state);
            for (const item of cached) {
              if (item.id === active || pending.has(item.id) || incomingEdits.has(item.id)) continue;
              if (memory.get(item.id) === item) memory.delete(item.id);
            }
          }
          show(result.drafts);
          if (result.unreadable)
            set({
              recoveryError: t(
                "Some local note drafts could not be read. They have been kept in storage; other drafts are still available.",
              ),
            });
          if (result.migrationPending) failure();
        }
      } catch {
        if (scope.isCurrent() && sequence === readSequence) failure();
      }
    },
    async recoverDraft(id, asCopy = false) {
      if (get().recoveryBusy) return;
      const draft = get().recoveryDrafts.find((item) => item.id === id);
      if (!draft || draft.scope !== draftScope(capture())) return;
      // Incoming material has no saved base note. It can only be explicitly
      // saved as a new note, never opened as an existing note for autosave.
      if (draft.incoming) return;
      if (draft.attachmentMarkdown) {
        if (asCopy) return;
        const scope = capture();
        if (get().editorLocked || get().transferBusy) return;
        const selected = get().selectedNote;
        // Resolve the original reference through the Host to disambiguate same-ID
        // copies when the note has moved since the attachment was uploaded.
        const opened = selected?.id === draft.note.id && selected.notebookId === draft.note.notebookId
          ? selected
          : await get().selectNote(draft.note);
        const state = get();
        if (!scope.isCurrent() || state.editorLocked || state.transferBusy ||
            !opened || !matchesNoteReference(opened, draft.note) ||
            state.selectedNote?.id !== opened.id || state.selectedNote.notebookId !== opened.notebookId)
          return;
        if (hasAttachment(attachmentPaths(state.draftContent), draft.attachmentMarkdown)) {
          if (state.dirty) rememberSource(idFor(state), draft);
          else await forget(draft);
          return;
        }
        rememberSource(idFor(state), draft);
        set({ preview: false });
        get().setDraft({ content: appendAttachment(state.draftContent, draft.attachmentMarkdown) });
        return;
      }
      if (asCopy) {
        await saveCopy(draft);
        return;
      }
      const ticket = await guard.prepare();
      if (!ticket) return;
      const check = get().syncLeaveGuard.current;
      if (check && (!(await check()) || !get().recoveryDrafts.some(item => item.id === id && item.revision === draft.revision))) return;
      const unlock = guard.lock(ticket);
      if (!unlock) return;
      set({ recoveryBusy: true, error: null });
      try {
        // Preserve the saved base version; Host CAS decides whether saving is safe.
        rememberSource(
          JSON.stringify([draft.scope, writer, draft.note.notebookId, draft.note.id]),
          draft,
        );
        get().cancelAutosave();
        set({
          selectedNote: draft.note,
          selectedNotebookId: draft.note.notebookId,
          mode: "library",
          preview: false,
          draftTitle: draft.title,
          draftIcon: draft.icon,
          draftContent: draft.content,
          draftTags: [...draft.tags],
          dirty: true,
          editorCopyPaused: !!draft.saveAttemptNotebookId,
          saveDisabled: false,
          saveState: "dirty",
        });
      } catch {
        if (ticket.isCurrent())
          set({
            error: new Error(
              t("Could not recover this note. Keep the draft, retry, or download it."),
            ),
          });
      } finally {
        unlock();
        if (ticket.isCurrent()) set({ recoveryBusy: false });
      }
    },
    async discardDraft(id, revision) {
      const draft = get().recoveryDrafts.find((item) => item.id === id);
      if (!draft || get().recoveryBusy || (revision !== undefined && draft.revision !== revision)) return;
      // An open unsaved editor owns this draft until it is saved or switched away.
      if (get().dirty && id === idFor(get())) return;
      await forget(draft);
    },
    downloadDraft(id) {
      const draft = get().recoveryDrafts.find((item) => item.id === id);
      if (!draft) return;
      try {
        download(
          `${safeFileName(draft.title || "note")}-draft.md`,
          noteFrontmatter(draft.title, draft.tags, draft.note.source?.url) + draft.content,
          "text/markdown",
        );
      } catch {
        failure();
      }
    },
    async receiveIncomingDraft(input, isCurrent, verify) {
      const scope = capture();
      if (disposed || !scope.workspaceId || !scope.isCurrent() || !isCurrent() ||
          typeof input.title !== "string" || typeof input.content !== "string" ||
          exceedsByteLimit(input.content, 128 * 1024)) throw new Error("incoming_draft_unavailable");
      const draft = incoming(draftScope(scope), input);
      const { id } = draft;
      if (!scope.isCurrent() || !isCurrent()) throw new Error("incoming_draft_unavailable");
      // Do not modify the open editor or claim success before durable storage.
      await repository.put(draft);
      try {
        if (disposed || !scope.isCurrent() || !isCurrent()) throw new Error("incoming_draft_unavailable");
        await verify?.();
        if (disposed || !scope.isCurrent() || !isCurrent()) throw new Error("incoming_draft_unavailable");
      } catch (error) {
        // This id and revision were created exclusively by this handoff. The
        // conditional delete cannot remove a newer edit made by another view.
        try { await repository.remove(draft.id, draft.revision); } catch { failure(); }
        throw error;
      }
      memory.set(id, draft);
      show();
    },
    updateIncomingDraft(id, patch) {
      const previous = get().recoveryDrafts.find((item) => item.id === id && item.incoming);
      if (!previous || previous.scope !== draftScope(capture()) || get().recoveryBusy || get().editorLocked) return;
      const content = patch.content ?? previous.content;
      const title = patch.title ?? previous.title;
      // A failed local creation can retain more than the external handoff allows.
      // Allow oversized fields to shrink in steps without blocking edits to the other field.
      const growsPastLimit = content !== previous.content && exceedsByteLimit(content, maxNoteBytes - 1) &&
        exceedsByteLimit(content, new TextEncoder().encode(previous.content).length);
      if (growsPastLimit || title.length > Math.max(512, previous.title.length)) {
        set({ recoveryError: t("Draft is too large. Keep the previous content or download it.") });
        return;
      }
      const draft = { ...previous, title, content, revision: randomId(), updatedAt: new Date().toISOString() };
      if (!incomingEdits.has(id)) incomingEdits.set(id, { base: previous.revision });
      memory.set(id, draft);
      pending.set(id, draft);
      set({ recoveryPending: true, recoveryError: null });
      show();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void flush(); }, 250);
    },
    async saveIncomingDraft(id, notebookId) {
      const scope = capture();
      if (!scope.isCurrent() || get().recoveryBusy || get().editorLocked || get().transferBusy) return;
      const draft = get().recoveryDrafts.find(item => item.id === id && item.incoming && item.scope === draftScope(scope));
      if (draft && get().snapshot.notebooks.some(book => book.id === notebookId)) await saveCopy(draft, notebookId);
    },
    async acknowledgeDraftSave(id) {
      const scope = capture();
      if (!scope.isCurrent() || get().recoveryBusy || get().editorLocked || get().transferBusy) return;
      set({ recoveryBusy: true });
      try {
        await flush();
        if (!scope.isCurrent() || get().recoveryPending) return;
        const draft = get().recoveryDrafts.find((item) => item.id === id && item.scope === draftScope(scope));
        if (!draft?.saveAttemptNotebookId) return;
        const cleared = { ...draft, saveAttemptNotebookId: undefined, revision: randomId() };
        // Order this write with editor flushes. An acknowledgement applies only
        // to the revision the user reviewed, never to typing that followed it.
        await enqueue(async () => {
          const current = () => get().recoveryDrafts.find(item => item.id === id);
          if (!scope.isCurrent() || current()?.revision !== draft.revision) return;
          if (!await changeAttempt(draft, cleared) || !scope.isCurrent()) return;
          const live = current();
          if (!live) {
            // An editor save retired the draft while this write was pending.
            await repository.remove(id, cleared.revision);
          } else if (live.revision === draft.revision) {
            memory.set(id, cleared);
            show();
          }
        });
      } catch { if (scope.isCurrent()) failure(); }
      finally { if (scope.isCurrent()) set({ recoveryBusy: false }); }
    },
  };
  return {
    actions,
    observe(state: NotesState, previous: NotesState) {
      if (disposed) return;
      if (
        state.dirty &&
        (state.selectedNote?.id !== previous.selectedNote?.id ||
          state.selectedNote?.notebookId !== previous.selectedNote?.notebookId ||
          state.draftTitle !== previous.draftTitle ||
          state.draftIcon !== previous.draftIcon ||
          state.draftContent !== previous.draftContent ||
          state.draftTags !== previous.draftTags ||
          !previous.dirty ||
          state.selectedNote?.version !== previous.selectedNote?.version)
      )
        remember(state);
      if (
        previous.dirty &&
        !state.dirty &&
        state.saveState === "saved" &&
        state.selectedNote?.id === previous.selectedNote?.id &&
        state.selectedNote?.notebookId === previous.selectedNote?.notebookId
      ) {
        const id = idFor(previous);
        const draft = memory.get(id);
        // Reopening an ordinary draft loses the in-memory list of inserted links.
        // Include pending uploads for this exact note, even on a direct save retry.
        const sources = new Map((restored.get(id) ?? []).map(item => [item.id, item]));
        for (const item of state.recoveryDrafts) {
          if (item.attachmentMarkdown && item.scope === draftScope(owner) &&
              item.note.id === state.selectedNote?.id && item.note.notebookId === state.selectedNote.notebookId) {
            sources.set(item.id, item);
          }
        }
        if (draft) void forget(draft);
        restored.delete(id);
        let paths: Set<string> | undefined;
        for (const draft of sources.values()) {
          // The user may remove a recovered link before saving other edits.
          if (draft.attachmentMarkdown) {
            paths ??= attachmentPaths(state.selectedNote?.content ?? "");
            if (!hasAttachment(paths, draft.attachmentMarkdown)) continue;
          }
          void forget(draft);
        }
      }
    },
    retainNewNote,
    switchTarget() {
      if (!get().pendingNote?.retaining) void retainNewNote();
      remember(get());
      void flush();
      owner = capture();
      readSequence += 1;
      set({ recoveryDrafts: [], recoveryBusy: false, editorCopyPaused: false });
      show([]);
    },
    flush,
    async retainEditorCopy(state: NotesState) {
      if (!state.dirty || !state.selectedNote) return;
      const scope = capture();
      const id = idFor(state);
      const own = memory.get(id);
      const source = own ? undefined : openedDraft(state, id);
      await flush();
      let refreshed: NoteDraft[] | undefined;
      if (source && source.note.version === state.selectedNote.version && editorMatchesDraft(state, source)) {
        const { drafts, unreadable } = await repository.list(source.scope);
        if (drafts.some(item => item.id === source.id && item.revision === source.revision)) {
          // Detach it so saving the original later cannot retire the retained copy.
          if (scope.isCurrent()) restored.delete(id);
          return;
        }
        if (!unreadable) refreshed = drafts;
      }
      const draft: NoteDraft = {
        id: JSON.stringify([draftScope(scope), writer, "conflict", randomId()]),
        saveAttemptNotebookId: (own ?? source)?.saveAttemptNotebookId,
        revision: randomId(), scope: draftScope(scope), updatedAt: new Date().toISOString(),
        note: structuredClone(state.selectedNote), title: state.draftTitle,
        icon: state.draftIcon, content: state.draftContent, tags: [...state.draftTags],
      };
      // The independent copy must be durable before the editor may be replaced.
      // Later successful saves only retire the ordinary editor draft, never this copy.
      await repository.put(draft);
      memory.set(draft.id, draft);
      if (!scope.isCurrent()) return;
      if (refreshed && source && memory.get(source.id)?.revision === source.revision)
        memory.delete(source.id);
      show(refreshed);
      if (own) await forget(own);
    },
    async retainAttachment(scope: NotesOperationScope, editor: AttachmentEditor, markdown: string) {
      const id = JSON.stringify([draftScope(scope), writer, "attachment", randomId()]);
      const draft: NoteDraft = {
        ...editor,
        id,
        revision: randomId(),
        scope: draftScope(scope),
        updatedAt: new Date().toISOString(),
        content: appendAttachment(editor.content, markdown),
        attachmentMarkdown: markdown,
      };
      memory.set(id, draft);
      pending.set(id, draft);
      if (!disposed) {
        set({ recoveryPending: true });
        show();
      }
      await flush();
      return memory.has(id) && !pending.has(id);
    },
    listen() {
      const save = () => {
        void flush();
      };
      const hidden = () => {
        if (document.visibilityState === "hidden") save();
      };
      window.addEventListener("pagehide", save);
      document.addEventListener("visibilitychange", hidden);
      return () => {
        window.removeEventListener("pagehide", save);
        document.removeEventListener("visibilitychange", hidden);
      };
    },
    destroy() {
      if (!get().pendingNote?.retaining) void retainNewNote();
      remember(get());
      void flush();
      disposed = true;
      readSequence += 1;
    },
  };
}
