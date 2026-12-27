import { useEffect, useState } from "react";
import type { NotesSnapshot, NoteSummary } from "./notesLogic";
import type { NotesGatewayLike, NotesState, NotesStore } from "./notesStore";
import type { NotesOperationScope } from "./operation-scope";

type Lookup = () => Promise<NoteSummary[] | null>;

// Older hosts only return tagged titles alongside a filtered result. Fetch
// unfiltered summaries lazily and share one request for this snapshot.
export function linkLookup(
  snapshot: NotesSnapshot,
  { query, selectedTag, sourceOnly }: NotesState,
  gateway: NotesGatewayLike,
  scope: NotesOperationScope,
): Lookup | undefined {
  if (snapshot.linkTargets || !(query.trim() || selectedTag || sourceOnly)) return;
  async function read() {
    if (!scope.isCurrent()) return null;
    try {
      const { snapshot } = await gateway.list(scope.sceneId, scope.workspaceId, { notebookId: null });
      if (!scope.isCurrent() || !snapshot) return null;
      return snapshot.linkTargets ?? snapshot.notes;
    } catch {
      return null;
    }
  }
  let pending: ReturnType<Lookup> | undefined;
  return () => pending ??= read();
}

export function useNoteLinkTargets(store: NotesStore, needed: boolean) {
  const direct = store(state => state.snapshot.linkTargets ?? state.snapshot.notes);
  const lookup = store(state => state.linkLookup);
  const [resolved, setResolved] = useState<{ lookup: Lookup; notes: NoteSummary[] | null }>();
  useEffect(() => {
    if (!needed || !lookup) return;
    let live = true;
    void lookup().then(notes => {
      if (live) setResolved({ lookup, notes });
    });
    return () => { live = false; };
  }, [needed, lookup]);
  if (!lookup) return direct;
  return resolved?.lookup === lookup ? resolved.notes : null;
}
