import {
  createShortcutRepository,
  parseNoteShortcuts,
  type NoteShortcuts,
  type ShortcutChange,
  type ShortcutRepository,
} from "./shortcut-repository";

type Request = (
  sceneId: string,
  workspaceId: string,
  action: ShortcutChange | { kind: "read" },
  legacy?: NoteShortcuts,
) => Promise<unknown>;

export function createDesktopShortcutRepository(
  request: Request,
  legacy = createShortcutRepository(),
): ShortcutRepository {
  const migrated = new Set<string>();
  const retryAfter = new Map<string, number>();

  async function readLegacy(scope: string) {
    if (migrated.has(scope) || performance.now() < (retryAfter.get(scope) ?? 0)) return;
    retryAfter.delete(scope);
    try {
      return await legacy.read(scope);
    } catch (error) {
      // WebView2 can spend seconds reopening an unavailable IndexedDB backing
      // store. Don't make every queued pin, recent item and tray click pay that cost.
      if (error instanceof DOMException && error.name === "UnknownError") {
        retryAfter.set(scope, performance.now() + 30_000);
      }
    }
  }

  async function run(scope: string, action: ShortcutChange | { kind: "read" }) {
    const pair: unknown = JSON.parse(scope);
    if (!Array.isArray(pair) || pair.length !== 2 || pair.some(key => typeof key !== "string" || !key)) {
      throw new Error("Invalid note shortcut scope");
    }
    const [sceneId, workspaceId] = pair as [string, string];
    // The old copy stays intact. A failed read or Host write is eligible for
    // retry; the Host handles idempotency even across separate windows.
    const source = await readLegacy(scope);
    const previous = source && (source.recent.length || source.pinned.length) ? source : undefined;
    const reply = await request(sceneId, workspaceId, action, previous) as {
      shortcuts?: unknown;
      legacyAccepted?: unknown;
    } | null;
    if (typeof reply?.legacyAccepted !== "boolean") throw new Error("Invalid shortcut storage response");
    const result = parseNoteShortcuts(reply.shortcuts);
    if (source && (!previous || reply.legacyAccepted)) migrated.add(scope);
    return result;
  }
  return { read: (scope) => run(scope, { kind: "read" }), change: run };
}
