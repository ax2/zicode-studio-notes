import {
  createNoteDraftRepository,
  isNoteDraft,
  MAX_NOTE_DRAFT_BYTES,
  type NoteDraft,
  type NoteDraftRepository,
  withDraftLock,
} from "./draft-repository";

type Invoke = (command: string, params?: Record<string, unknown>) => Promise<unknown>;
type Request =
  | { kind: "list"; scope: string }
  | { kind: "put"; draft: NoteDraft }
  | { kind: "importLegacy"; draft: NoteDraft }
  | { kind: "remove"; id: string; revision: string };

const LEGACY_ID = "webview-draft-v1";
const COMPACT_LEGACY_PREFIX = "webview-v1:";
const encoder = new TextEncoder();
let localLegacyQueue = Promise.resolve();

function withLegacyLock<T>(operation: () => Promise<T>): Promise<T> {
  // The old database belongs to the WebView origin, so its reads, imports and
  // removals must be ordered across windows sharing that origin.
  if (globalThis.navigator?.locks) {
    return navigator.locks.request(LEGACY_ID, operation);
  }
  const pending = localLegacyQueue.then(operation);
  localLegacyQueue = pending.then(() => {}, () => {});
  return pending;
}

async function compactLegacyId(expanded: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(expanded)));
  const token = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return COMPACT_LEGACY_PREFIX + token;
}

function legacySource(id: string): { id: string; revision: string } | null {
  if (!id.startsWith(`["${LEGACY_ID}",`)) return null;
  try {
    const value: unknown = JSON.parse(id);
    if (!Array.isArray(value) || value.length !== 4 || !value.every((part) => typeof part === "string")) {
      return null;
    }
    return { id: value[2], revision: value[3] };
  } catch {
    return null;
  }
}

function nativeList(result: unknown): { drafts: unknown[]; unreadable: number } {
  if (typeof result !== "object" || !result) throw new Error("Invalid desktop draft response");
  const { drafts, unreadable } = result as { drafts?: unknown; unreadable?: unknown };
  if (!Array.isArray(drafts) || typeof unreadable !== "number" || !Number.isSafeInteger(unreadable) || unreadable < 0) {
    throw new Error("Invalid desktop draft response");
  }
  return { drafts, unreadable };
}

export function createDesktopNoteDraftRepository(
  invoke: Invoke,
  legacy: NoteDraftRepository = createNoteDraftRepository(),
): NoteDraftRepository {
  const compactSources = new Map<string, Pick<NoteDraft, "id" | "revision">>();
  const request = (value: Request) => invoke("note_draft_storage", { request: value });
  const persist = async (draft: NoteDraft) => {
    if (!isNoteDraft(draft)) throw new Error("Invalid note draft");
    await request({ kind: "put", draft });
  };
  const retireLegacy = async (source: Pick<NoteDraft, "id" | "revision">, migratedId: string) => {
    // If cleanup is temporarily unavailable, the verified native record still
    // wins on the next read and the original WebView copy remains recoverable.
    await legacy.remove(source.id, source.revision).then(() => compactSources.delete(migratedId)).catch(() => {});
  };

  const repository: NoteDraftRepository = {
    async list(scope) {
      const drafts = new Map<string, NoteDraft>();
      let unreadable = 0;
      let nativeAvailable = true;
      let migrationPending = false;
      try {
        const result = nativeList(await request({ kind: "list", scope }));
        unreadable += result.unreadable;
        for (const draft of result.drafts) {
          if (isNoteDraft(draft) && draft.scope === scope) drafts.set(draft.id, draft);
          else unreadable += 1;
        }
      } catch {
        nativeAvailable = false;
        unreadable += 1;
      }

      try {
        const result = await legacy.list(scope);
        unreadable += result.unreadable;
        for (const original of result.drafts) {
          if (!isNoteDraft(original) || original.scope !== scope) {
            unreadable += 1;
            continue;
          }
          const expanded = JSON.stringify([LEGACY_ID, scope, original.id, original.revision]);
          if (drafts.has(expanded)) {
            await retireLegacy(original, expanded);
            continue;
          }
          const migrated = { ...original, id: expanded };
          let size = encoder.encode(JSON.stringify(migrated)).length;
          if (size > MAX_NOTE_DRAFT_BYTES) {
            // Preserve the content and size limit while keeping each original revision distinct.
            migrated.id = await compactLegacyId(expanded).catch(() => expanded);
            size += encoder.encode(JSON.stringify(migrated.id)).length - encoder.encode(JSON.stringify(expanded)).length;
          }
          const { id } = migrated;
          if (id !== expanded) compactSources.set(id, { id: original.id, revision: original.revision });
          if (drafts.has(id)) {
            await retireLegacy(original, id);
            continue;
          }
          drafts.set(id, migrated);
          if (size > MAX_NOTE_DRAFT_BYTES) {
            migrationPending = true;
            continue;
          }
          if (!nativeAvailable) continue;
          try {
            const installed = await request({ kind: "importLegacy", draft: migrated });
            if (!isNoteDraft(installed) || installed.id !== id || installed.scope !== scope) {
              throw new Error("Invalid legacy draft migration response");
            }
            drafts.set(id, installed);
            await retireLegacy(original, id);
          } catch {
            // The original copy remains visible and can still be downloaded.
            unreadable += 1;
          }
        }
      } catch {
        unreadable += 1;
      }

      return {
        drafts: [...drafts.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        unreadable,
        ...(migrationPending ? { migrationPending: true as const } : {}),
      };
    },
    async put(draft) {
      await persist(draft);
      const source = legacySource(draft.id) ?? compactSources.get(draft.id);
      if (source) await retireLegacy(source, draft.id);
    },
    async remove(id, revision) {
      await request({ kind: "remove", id, revision });
      const source = legacySource(id) ?? compactSources.get(id);
      if (source) {
        await legacy.remove(source.id, source.revision);
        compactSources.delete(id);
      }
    },
  };
  const migratedId = (id: string) => id.startsWith(COMPACT_LEGACY_PREFIX) || legacySource(id) !== null;
  const write = <T>(id: string, operation: () => Promise<T>) =>
    migratedId(id) ? withLegacyLock(operation) : withDraftLock(id, operation);
  return {
    list: (scope) => withLegacyLock(() => repository.list(scope)),
    put: draft => write(draft.id, () => repository.put(draft)),
    remove: (id, revision) => write(id, () => repository.remove(id, revision)),
    replace: (draft, expectedRevision) => write(draft.id, async () => {
      // Only a current native record can authorize a write. A legacy fallback
      // may still be readable when the native store is unavailable.
      const { drafts, unreadable } = nativeList(await request({ kind: "list", scope: draft.scope }));
      const current = drafts.find(item => isNoteDraft(item) && item.id === draft.id && item.scope === draft.scope);
      if (!current && unreadable) throw new Error("Draft storage unavailable");
      if (!isNoteDraft(current) || current.revision !== expectedRevision) return false;
      await repository.put(draft);
      return true;
    }),
  };
}
