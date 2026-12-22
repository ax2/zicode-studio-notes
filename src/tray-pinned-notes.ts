import { t } from "@zicode/studio-sdk";
import type { NotesGatewayLike } from "./notesStore";
import { type NoteReference, referenceKey, type ShortcutRepository } from "./shortcut-repository";

export type TrayNoteLocation = NoteReference & { workspaceId: string; sceneId: string };
type Scope = Pick<TrayNoteLocation, "workspaceId" | "sceneId">;
type Item = NoteReference & { title: string };
type Snapshot = Scope & { items: Item[] };

export function createTrayPinnedNotes({
  scope,
  repository,
  gateway,
  send,
}: {
  scope(): Scope | undefined;
  repository: ShortcutRepository;
  gateway: Pick<NotesGatewayLike, "get">;
  send(snapshot: Snapshot): Promise<unknown>;
}) {
  let revision = 0;
  let published = "";
  let queue = Promise.resolve();
  const owns = (expected: Scope, sequence: number) => {
    const known = scope();
    return revision === sequence && known?.workspaceId === expected.workspaceId && known.sceneId === expected.sceneId;
  };

  function publish(expected: Scope, sequence: number, notes: Item[]) {
    const seen = new Set<string>();
    const items: Item[] = [];
    for (const { notebookId, id, title } of notes) {
      if (items.length === 5) break;
      const key = referenceKey({ notebookId, id });
      if (seen.has(key)) continue;
      seen.add(key);
      const text = title.replace(/\p{Cc}/gu, " ").trim() || t("Untitled");
      items.push({ notebookId, id, title: [...text].slice(0, 96).join("").trimEnd() });
    }
    const snapshot = { ...expected, items };
    const key = JSON.stringify(snapshot);
    queue = queue.then(async () => {
      if (key === published || !owns(expected, sequence)) return;
      await send(snapshot);
      published = key;
    }).catch(() => {});
    return queue;
  }

  return {
    async refresh() {
      const expected = scope();
      if (!expected) return;
      const sequence = ++revision;
      try {
        const { pinned } = await repository.read(JSON.stringify([expected.sceneId, expected.workspaceId]));
        if (!owns(expected, sequence)) return;
        const results = await Promise.allSettled(pinned.slice(0, 5).map(async (reference) => {
          const { note } = await gateway.get(expected.sceneId, expected.workspaceId, reference.notebookId, reference.id);
          if (note.notebookId !== reference.notebookId || note.id !== reference.id) return null;
          return { notebookId: note.notebookId, id: note.id, title: note.title };
        }));
        await publish(expected, sequence, results.flatMap(result =>
          result.status === "fulfilled" && result.value ? [result.value] : []));
      } catch {
        if (owns(expected, sequence)) await publish(expected, sequence, []);
      }
    },
    update(expected: Scope, notes: Item[]) {
      if (!owns(expected, revision)) return;
      void publish(expected, ++revision, notes);
    },
    dispose() { revision++; },
  };
}
