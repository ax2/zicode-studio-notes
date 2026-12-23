// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createDesktopNoteDraftRepository } from "./desktop-draft-repository";
import { draftScope, MAX_NOTE_DRAFT_BYTES, type NoteDraft, replaceDraft } from "./draft-repository";

const scope = draftScope({ sceneId: "programming", workspaceId: "work" });
const other = draftScope({ sceneId: "programming", workspaceId: "other" });

const draft: NoteDraft = {
  id: "original-draft",
  revision: "first-revision",
  scope,
  updatedAt: "2026-12-04T02:00:00.000Z",
  note: { id: "note", notebookId: "book", title: "Stored", content: "Saved", tags: [] },
  title: "Writing",
  icon: "📝",
  content: "Unsaved 中文 edits",
  tags: ["local"],
};

function records(initial: NoteDraft[] = []) {
  const data = new Map(initial.map((item) => [item.id, structuredClone(item)]));
  return {
    data,
    list: vi.fn(async (target: string) => ({
      drafts: [...data.values()].filter((value) => value.scope === target),
      unreadable: 0,
    })),
    put: vi.fn(async (value: NoteDraft) => { data.set(value.id, structuredClone(value)); }),
    remove: vi.fn(async (id: string, rev: string) => {
      if (data.get(id)?.revision === rev) data.delete(id);
    }),
  };
}

function desktop() {
  const native = records();
  const invoke = vi.fn(async (command: string, params?: Record<string, unknown>) => {
    expect(command).toBe("note_draft_storage");
    const request = params?.request as {
      kind: string; scope: string; draft: NoteDraft; id: string; revision: string;
    };
    switch (request.kind) {
      case "list": return native.list(request.scope);
      case "put": return native.put(request.draft);
      case "remove": return native.remove(request.id, request.revision);
      case "importLegacy": {
        if (!native.data.has(request.draft.id)) await native.put(request.draft);
        return native.data.get(request.draft.id);
      }
      default: throw new Error("Unexpected draft command");
    }
  });
  return { invoke, native };
}

const size = (value: NoteDraft) => new TextEncoder().encode(JSON.stringify(value)).length;
function draftAtLimit(id = JSON.stringify([scope, "d3b5ac93-b340-4a66-82e8-9cfc0037461a", "book", "note"])) {
  const original = { ...draft, id, content: "" };
  original.content = "x".repeat(MAX_NOTE_DRAFT_BYTES - size(original));
  return original;
}

function enforceNativeLimit(native: ReturnType<typeof records>) {
  native.put.mockImplementation(async (value) => {
    if (size(value) > MAX_NOTE_DRAFT_BYTES) throw new Error("note_draft_too_large");
    native.data.set(value.id, structuredClone(value));
  });
}

it("reopens drafts from the same desktop profile even when the WebView origin changes", async () => {
  const { invoke } = desktop();
  const start = createDesktopNoteDraftRepository(invoke, records());
  const reopened = createDesktopNoteDraftRepository(invoke, records());
  await start.put(draft);
  await start.put({ ...draft, id: "different-workspace", scope: other });

  expect(await reopened.list(scope)).toEqual({ drafts: [draft], unreadable: 0 });
  await reopened.remove(draft.id, "stale-revision");
  expect((await start.list(scope)).drafts).toEqual([draft]);
  await reopened.remove(draft.id, draft.revision);
  expect((await start.list(scope)).drafts).toEqual([]);
  expect((await start.list(other)).drafts).toHaveLength(1);
});

it("copies legacy drafts before attempting to remove the original revision", async () => {
  const { invoke, native } = desktop();
  const legacy = records([draft]);
  const repo = createDesktopNoteDraftRepository(invoke, legacy);
  const migrated = (await repo.list(scope)).drafts[0];
  expect(migrated).toMatchObject({ scope, revision: draft.revision, content: draft.content });
  expect(legacy.remove).toHaveBeenCalledWith(draft.id, draft.revision);
  expect(native.put.mock.invocationCallOrder[0]).toBeLessThan(legacy.remove.mock.invocationCallOrder[0]);

  const reopened = createDesktopNoteDraftRepository(invoke, records());
  expect((await reopened.list(scope)).drafts).toEqual([migrated]);
});

it("allows only one window to mark a stored revision and never recreates a removed draft", async () => {
  const { invoke, native } = desktop();
  const first = createDesktopNoteDraftRepository(invoke, records());
  const second = createDesktopNoteDraftRepository(invoke, records());
  await first.put(draft);
  const attempts = [first, second].map((repository, index) =>
    replaceDraft(repository, { ...draft, revision: String(index), saveAttemptNotebookId: "book" }, draft.revision));
  const results = await Promise.all(attempts);
  expect(results.filter(Boolean)).toHaveLength(1);
  const saved = native.data.get(draft.id)!;
  expect(saved.revision).toBe(String(results.indexOf(true)));
  await first.remove(draft.id, saved.revision);
  expect(await replaceDraft(second, draft, saved.revision)).toBe(false);
  expect(native.data.has(draft.id)).toBe(false);
});

it("does not use a legacy fallback to authorize a retry when native reads fail", async () => {
  const { invoke, native } = desktop();
  const legacy = records([draft]);
  legacy.remove.mockRejectedValueOnce(new Error("Legacy cleanup unavailable"));
  const repository = createDesktopNoteDraftRepository(invoke, legacy);
  const migrated = (await repository.list(scope)).drafts[0];
  const marked = { ...migrated, saveAttemptNotebookId: "book", revision: "attempt" };
  await native.put(marked);
  native.list.mockRejectedValueOnce(new Error("Native store unavailable"));
  await expect(replaceDraft(repository, { ...migrated, revision: "stale" }, migrated.revision)).rejects.toThrow();
  expect(native.data.get(marked.id)).toEqual(marked);
  expect(legacy.data.get(draft.id)).toEqual(draft);
});

it("keeps a local copy available when migration fails and retries without dropping the original", async () => {
  const { invoke, native } = desktop();
  const legacy = records([draft]);
  const repo = createDesktopNoteDraftRepository(invoke, legacy);
  native.put.mockRejectedValueOnce(new Error("Disk unavailable"));
  const retryable = await repo.list(scope);
  expect(retryable).toMatchObject({ drafts: [{ content: draft.content }], unreadable: 1 });
  expect(legacy.remove).not.toHaveBeenCalled();
  expect(legacy.data.get(draft.id)).toEqual(draft);

  expect(await repo.list(scope)).toEqual({ drafts: retryable.drafts, unreadable: 0 });
  expect(legacy.data.has(draft.id)).toBe(false);
});

it("uses the existing desktop version if legacy retirement has to be retried", async () => {
  const { invoke, native } = desktop();
  const legacy = records([draft]);
  legacy.remove.mockRejectedValueOnce(new Error("Legacy transaction unavailable"));
  const repo = createDesktopNoteDraftRepository(invoke, legacy);
  const migrated = (await repo.list(scope)).drafts[0];
  const latest = { ...migrated, content: "Updated on desktop", revision: "new-desktop-revision" };
  // This write can come from a different Studio window while the original
  // WebView copy is still waiting to be retired.
  await native.put(latest);
  native.list.mockResolvedValueOnce({ drafts: [], unreadable: 0 });
  expect(await repo.list(scope)).toEqual({ drafts: [latest], unreadable: 0 });
  expect(native.data.get(latest.id)).toEqual(latest);
  expect(legacy.data.has(draft.id)).toBe(false);
});

it("moves a legacy editor draft at the 8 MiB limit into fixed desktop storage", async () => {
  const { invoke, native } = desktop();
  const original = draftAtLimit();
  expect(size(original)).toBe(MAX_NOTE_DRAFT_BYTES);
  enforceNativeLimit(native);
  const legacy = records([original]);

  const migrated = await createDesktopNoteDraftRepository(invoke, legacy).list(scope);
  expect(migrated.unreadable).toBe(0);
  expect(legacy.data.has(original.id)).toBe(false);
  const reopened = await createDesktopNoteDraftRepository(invoke, records()).list(scope);
  expect(reopened).toEqual(migrated);
  expect(reopened.drafts[0].content).toBe(original.content);
});

it("keeps a legacy draft readable when an unusually short ID leaves no room for migration", async () => {
  const { invoke, native } = desktop();
  const original = draftAtLimit("x");
  const legacy = records([original]);
  const result = await createDesktopNoteDraftRepository(invoke, legacy).list(scope);

  expect(result.migrationPending).toBe(true);
  expect(result.drafts[0].content).toBe(original.content);
  expect(legacy.data.get(original.id)).toEqual(original);
  expect(legacy.remove).not.toHaveBeenCalled();
  expect(native.put).not.toHaveBeenCalled();
});

it("finishes a migrated draft deletion before other windows can import the same legacy revision", async () => {
  const { invoke, native } = desktop();
  enforceNativeLimit(native);
  const original = draftAtLimit();
  const legacy = records([original]);
  legacy.remove.mockRejectedValueOnce(new Error("Legacy transaction unavailable"));
  const repo = createDesktopNoteDraftRepository(invoke, legacy);
  const migrated = (await repo.list(scope)).drafts[0];
  expect(legacy.data.has(original.id)).toBe(true);

  let performed!: () => void;
  let resume!: () => void;
  const started = new Promise<void>((resolve) => { performed = resolve; });
  const release = new Promise<void>((resolve) => { resume = resolve; });
  legacy.remove.mockImplementationOnce(async (id, revision) => {
    performed();
    await release;
    if (legacy.data.get(id)?.revision === revision) legacy.data.delete(id);
  });

  const deletion = repo.remove(migrated.id, migrated.revision);
  await started;
  const reads = [0, 1].map(() => createDesktopNoteDraftRepository(invoke, legacy).list(scope));
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(native.list).toHaveBeenCalledOnce();
  } finally {
    resume();
    await Promise.all([deletion, ...reads]);
  }
  expect(await Promise.all(reads)).toEqual([
    { drafts: [], unreadable: 0 },
    { drafts: [], unreadable: 0 },
  ]);
  expect(native.data.has(migrated.id)).toBe(false);
  expect(legacy.data.has(original.id)).toBe(false);
});

it("uses the shared WebView origin lock for migration and migrated draft removal", async () => {
  const request = vi.fn(async (_name: string, operation: () => Promise<unknown>) => operation());
  vi.stubGlobal("navigator", { locks: { request } });
  try {
    const { invoke } = desktop();
    const repo = createDesktopNoteDraftRepository(invoke, records([draft]));
    const migrated = (await repo.list(scope)).drafts[0];
    await repo.remove(migrated.id, migrated.revision);
    expect(request.mock.calls.map(([name]) => name)).toEqual(["webview-draft-v1", "webview-draft-v1"]);
  } finally {
    vi.unstubAllGlobals();
  }
});
