import { notifyNotesSyncLocalChange, watchNotesSyncLocalChanges } from "@zicode/studio-sdk";
import { NotesSyncConflictsReview, type ConflictReviewGuard } from "./NotesSyncConflictsReview";
import type { ConflictApplied } from "./notes-sync-conflict-state";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { type NotesSyncRunStatus, notesSyncMessage, parseNotesSyncRunStatus } from "./notes-sync-task-state";

export interface SavedSyncConnection { endpoint: string; username: string; vaultId: string }
type Invoke = (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;
type Confirmation = { workspaceId: string; sceneId: string; revision: string; endpoint: string; username: string; vaultId: string };

function useRetrySeconds(deadline: number | undefined) {
  const [now, setNow] = useState(Date.now);
  const deadlineMs = deadline === undefined ? undefined : deadline * 1000;

  useEffect(() => {
    if (deadlineMs === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const current = Date.now();
      setNow(current);
      if (current < deadlineMs) timer = setTimeout(update, Math.min(1000, deadlineMs - current));
    };
    update();
    return () => clearTimeout(timer);
  }, [deadlineMs]);

  return deadlineMs === undefined ? undefined : Math.max(0, Math.ceil((deadlineMs - now) / 1000));
}

export function NotesSyncRunControl({ workspaceId, sceneId: panelScene, revision, connection, ready, getWorkspaceId, getSceneId, onRefreshSettings, invoke, reviewGuard }: {
  reviewGuard?: ConflictReviewGuard;
  workspaceId?: string; sceneId?: string; revision: string | null; connection: SavedSyncConnection; ready: boolean;
  getWorkspaceId?: () => string | undefined; getSceneId?: () => string;
  onRefreshSettings?: () => void | Promise<void>; invoke?: Invoke;
}) {
  const native = invoke;
  // Task and schedule share the panel's scene even when a late reply
  // causes only this control to render. Standalone controls read it directly.
  const sceneId = panelScene ?? (getSceneId?.() || "programming");
  const [status, setStatus] = useState<NotesSyncRunStatus | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<"status" | "start" | "cancel" | null>(null);
  const [error, setError] = useState("");
  const [unconfirmed, setUnconfirmed] = useState<NotesSyncRunStatus | null>(null);
  const [openReview, setOpenReview] = useState<string | null>(null);
  const [localProof, setLocalProof] = useState<ConflictApplied | null>(null);
  const reviewScope = status?.state === "conflicts" && status.conflictsAvailable && status.runId && revision && workspaceId
    ? { workspaceId, sceneId, runId: status.runId, revision } : null;
  const reviewKey = reviewScope && JSON.stringify(reviewScope);
  useLayoutEffect(() => {
    if (openReview && openReview !== reviewKey) setOpenReview(null);
  }, [openReview, reviewKey]);
  const generation = useRef(0), requestVersion = useRef(0);
  // A host render can replace either getter without changing the review target.
  // Pending actions must still check the latest getters before accepting a result.
  const getters = useRef({ getWorkspaceId, getSceneId });
  useLayoutEffect(() => { getters.current = { getWorkspaceId, getSceneId }; }, [getWorkspaceId, getSceneId]);
  const current = useCallback(() => {
    const { getWorkspaceId, getSceneId } = getters.current;
    return Boolean(workspaceId && (getWorkspaceId ? getWorkspaceId() : workspaceId) === workspaceId
      && (getSceneId?.() || "programming") === sceneId);
  }, [workspaceId, sceneId]);

  useLayoutEffect(() => {
    if (panelScene !== undefined && !current()) void onRefreshSettings?.();
  });

  const readStatus = useCallback(async () => {
    // A refresh may discover another run or a local resolution awaiting upload.
    setConfirmation(null);
    if (!native || !workspaceId || !current()) {
      setError(t("Workspace or scene changed. Refresh cloud sync settings.")); return;
    }
    const epoch = generation.current, version = ++requestVersion.current;
    setBusy("status"); setError("");
    try {
      const value = parseNotesSyncRunStatus(await native("notes_sync_task", { request: { kind: "status", workspaceId, sceneId } }));
      if (generation.current === epoch && version === requestVersion.current && current()) setStatus(value);
    } catch {
      if (generation.current === epoch && version === requestVersion.current) setError(t("Could not read sync status. Refresh sync status to try again."));
    } finally {
      if (generation.current === epoch && version === requestVersion.current) setBusy(null);
    }
  }, [native, workspaceId, sceneId, current]);

  useEffect(() => {
    generation.current++; requestVersion.current++;
    setStatus(null); setConfirmation(null); setError(""); setUnconfirmed(null); setBusy(null); setOpenReview(null); setLocalProof(null);
    void readStatus();
    return () => { generation.current++; requestVersion.current++; };
  }, [readStatus]);
  useEffect(() => {
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.workspaceId === workspaceId && detail.sceneId === sceneId && current() && !busy) void readStatus();
    };
    window.addEventListener("notes-sync-running", refresh);
    return () => window.removeEventListener("notes-sync-running", refresh);
  }, [workspaceId, sceneId, current, busy, readStatus]);
  useEffect(() => watchNotesSyncLocalChanges(
    () => current() && busy !== "start" && busy !== "cancel" ? workspaceId : undefined,
    readStatus,
  ), [busy, current, readStatus, workspaceId]);
  // Once the destination changes, returning to the old values cannot revive consent.
  useLayoutEffect(() => {
    setConfirmation(null);
  }, [ready, workspaceId, sceneId, revision, connection.endpoint, connection.username, connection.vaultId]);
  useEffect(() => {
    if (!status?.running || busy || error) return;
    const timer = setTimeout(() => { void readStatus(); }, 750);
    return () => clearTimeout(timer);
  }, [status, busy, error, readStatus]);

  const matchesConfirmation = () => confirmation && confirmation.workspaceId === workspaceId && confirmation.sceneId === sceneId
    && confirmation.revision === revision && confirmation.endpoint === connection.endpoint
    && confirmation.username === connection.username && confirmation.vaultId === connection.vaultId;
  const staleRetry = status?.state === "rateLimited" && status.retryRevision !== undefined && status.retryRevision !== revision;
  const currentState = staleRetry ? "idle" : status?.state;
  const retrySeconds = useRetrySeconds(currentState === "rateLimited" ? status?.retryAtUnixSeconds : undefined);
  const retryBlocked = retrySeconds !== undefined && retrySeconds > 0 && status?.retryRevision === revision;
  const reviewing = reviewKey !== null && openReview === reviewKey;
  const startAllowed = ready && native && revision && status && !status.running && !busy && !error && !retryBlocked && !reviewing && current();
  const cancelAllowed = status?.running && status.runId && !error && current()
    && busy !== "start" && busy !== "cancel";
  const unconfirmedAction = unconfirmed && status?.runId === unconfirmed.runId && status.running === unconfirmed.running;

  async function action(kind: "start" | "cancel") {
    if (!native || !workspaceId || !current()) {
      setConfirmation(null); setError(t("Workspace or scene changed. Refresh cloud sync settings.")); return;
    }
    if (busy === "start" || busy === "cancel") return;
    if (kind === "start" && (!startAllowed || !matchesConfirmation())) return;
    if (kind === "cancel" && !cancelAllowed) return;
    const epoch = generation.current, version = ++requestVersion.current;
    const isCurrent = () => generation.current === epoch && version === requestVersion.current && current();
    // Starting must identify a new run. Cancellation belongs only to the run
    // that was displayed when the user clicked, even if another run takes over.
    const matchesRun = ({ runId }: NotesSyncRunStatus) =>
      runId !== null && (kind === "start" ? runId !== status?.runId : runId === status?.runId);
    if (kind === "start") setStatus(null);
    setBusy(kind); setError(""); setUnconfirmed(null); setConfirmation(null); setOpenReview(null); setLocalProof(null);
    try {
      const value = parseNotesSyncRunStatus(await native("notes_sync_task", { request: {
        kind, workspaceId, sceneId, ...(kind === "start" ? { revision, confirmed: true } : { runId: status?.runId }),
      } }));
      if (!matchesRun(value)) throw Error("Unexpected sync run");
      if (isCurrent()) setStatus(value);
    } catch {
      if (!isCurrent()) return;
      // A lost or unrelated receipt does not mean the action failed. Only read back.
      try {
        const value = parseNotesSyncRunStatus(await native("notes_sync_task", { request: { kind: "status", workspaceId, sceneId } }));
        if (!isCurrent()) return;
        if (!matchesRun(value)) {
          setStatus(null);
          setError(t("Could not confirm the sync action. Check the current status before trying again."));
          return;
        }
        setStatus(value);
        if (kind === "cancel" && value.running) setUnconfirmed(value);
      } catch {
        if (isCurrent()) setError(t("Could not start or cancel sync. Refresh settings and check Notes permissions."));
      }
    } finally {
      if (generation.current === epoch && version === requestVersion.current) setBusy(null);
    }
  }

  async function refresh() {
    if (busy) return;
    setUnconfirmed(null);
    if (!current() && onRefreshSettings) { try { await onRefreshSettings(); } catch { setError(t("Could not read sync status. Refresh sync status to try again.")); } return; }
    await readStatus();
  }
  const reviewAvailable = !busy && !error && current();
  const proofIsCurrent = Boolean(localProof && localProof.runId === status?.runId && localProof.revision === revision && current());
  return <section className="settings-section" aria-label={t("Manual notes sync")}>
    {status && !status.running && currentState !== "idle" && <h3 className="settings-section-title">{t("Last sync result")}</h3>}
    <p role="status">{error ? t("Sync status is unavailable.") : currentState ? t(currentState === "conflicts" && status?.conflictsAvailable ? "Conflicting changes are kept. Review each version to choose what to save." : notesSyncMessage(currentState)) : t("Loading…")}</p>
    {status && currentState === "rateLimited" && (retrySeconds !== undefined
      ? <p>{retrySeconds > 0
        ? t("Wait before retrying: {seconds} s.").replace("{seconds}", String(retrySeconds))
        : t("The server wait has ended. You can sync again manually.")}</p>
      : status.retryAfterSeconds !== null && <p>{t("Server requested a wait of {seconds} seconds. Retry manually after the wait.").replace("{seconds}", String(status.retryAfterSeconds))}</p>)}
    {status?.state === "conflicts" && <p>{t("Conflicting records: {count}").replace("{count}", String(status.conflictCount))}</p>}
    {error ? <p role="alert">{error}</p> : unconfirmedAction && <p role="alert">{t("Could not confirm the sync action. Check the current status before trying again.")}</p>}
    <p className="ui-muted">{t("Only saved notebooks, notes, attachments and deletion records are synced. Drafts and Studio credentials stay local. Saving settings never starts sync.")}</p>
    <p className="ui-muted">{t("Leaving settings keeps sync running. Exiting Studio stops the current run.")}</p>
    {status?.running ? <button type="button" className="ui-button ui-button--secondary" disabled={!cancelAllowed} onClick={() => void action("cancel")}>{t("Cancel sync")}</button> :
      <button type="button" className="ui-button ui-button--primary" disabled={!startAllowed} onClick={() => {
        if (startAllowed && workspaceId && revision) setConfirmation({ workspaceId, sceneId, revision, ...connection });
      }}>{t("Sync now")}</button>}
    <button type="button" className="ui-button ui-button--secondary" disabled={Boolean(busy)} onClick={() => void refresh()}>{t("Refresh sync status")}</button>
    {reviewing && <p className="ui-muted">{t("Close the review to sync.")}</p>}
    {localProof && proofIsCurrent && <div role="status">
      {status?.state !== "resolvedLocally" && <p>{t("Conflict choices are saved on this device and are waiting to upload. Use Sync now to upload them.")}</p>}
      <p>{t("Conflict copies: {notes} notes in {notebooks} notebooks.").replace("{notes}", String(localProof.copiedNotes)).replace("{notebooks}", String(localProof.copiedNotebooks))}</p>

    </div>}
    {(proofIsCurrent || status?.state === "resolvedLocally") && <button type="button" className="ui-button ui-button--secondary" disabled={!current()} onClick={() => { if (workspaceId && current()) notifyNotesSyncLocalChange(workspaceId); }}>{t("Refresh notes list")}</button>}
    {reviewScope && native && !proofIsCurrent && <>
      <button type="button" className="ui-button ui-button--secondary" aria-expanded={reviewing}
        disabled={!ready || !reviewAvailable || reviewing} onClick={() => {
          setConfirmation(null);
          setOpenReview(reviewKey);
        }}>{t("Resolve sync conflicts")}</button>
      {reviewing && <NotesSyncConflictsReview key={reviewKey} guard={reviewGuard}
        scope={reviewScope} enabled={ready} statusAvailable={reviewAvailable} expectedTotal={status?.conflictCount}
        current={current} invoke={native} libraryId={connection.vaultId}
        onClose={() => setOpenReview(null)} onApplied={result => {
          setOpenReview(null);
          setLocalProof(result);
        }} />}
    </>}
    {confirmation && ready && matchesConfirmation() && !status?.running && !retryBlocked && <div className="ui-panel">
      <p>{t("Sync saved notes with this WebDAV destination?")}</p>
      <dl><dt>{t("WebDAV address")}</dt><dd translate="no">{connection.endpoint}</dd>
        <dt>{t("WebDAV username")}</dt><dd translate="no">{connection.username}</dd>
        <dt>{t("Sync library ID")}</dt><dd translate="no">{connection.vaultId}</dd></dl>
      <p>{t("Cloud changes may be merged into local saved notes. Conflicts will be kept without choosing a side.")}</p>
      <button type="button" className="ui-button ui-button--primary" disabled={Boolean(busy) || !startAllowed} onClick={() => void action("start")}>{t("Confirm and sync")}</button>
      <button type="button" className="ui-button ui-button--secondary" onClick={() => setConfirmation(null)}>{t("Cancel")}</button>
    </div>}
  </section>;
}
