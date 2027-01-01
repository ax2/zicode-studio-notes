import { useCallback, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { matchesDestination, readConnection, type Connection } from "./notes-sync-connection";
import { NotesSyncRunControl } from "./NotesSyncRunControl";
import type { ReviewProgress } from "./NotesSyncConflictsReview";
import { NotesSyncSchedule } from "./NotesSyncSchedule";
import { NotesSyncHistory, type RestoreTarget } from "./NotesSyncHistory";

type Status = {
  revision: string | null; connection: Connection;
  credentialStorage: "system" | "disabled";
  passwordConfigured?: boolean; keyConfigured?: boolean;
  state: string; syncAvailable: boolean;
};
type Invoke = (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;

const discardChoices = {
  closeReview: "Close the review and discard unsaved conflict choices?",
  refresh: "Refresh settings and discard unsaved conflict choices?",
  leave: "Leave settings and discard unsaved conflict choices?",
};

const statusLabels: Record<string, string> = {
  unconfigured: "Cloud sync is not configured.",
  credentialStorageDisabled: "System credentials are disabled in this isolated profile.",
  credentialsUnavailable: "System credential storage is unavailable. Your saved configuration is kept.",
  credentialsMissing: "Configuration saved. Add the cloud password and recovery code to complete setup.",
  configured: "Configuration and credentials are saved. Sync has not started.",
};

function readStatus(value: unknown): Status {
  const status = value as Partial<Status> | null;
  if (!status || typeof status.state !== "string" || !Object.hasOwn(statusLabels, status.state) ||
    (status.credentialStorage !== "system" && status.credentialStorage !== "disabled") ||
    typeof status.syncAvailable !== "boolean" ||
    (status.passwordConfigured !== undefined && typeof status.passwordConfigured !== "boolean") ||
    (status.keyConfigured !== undefined && typeof status.keyConfigured !== "boolean") ||
    (status.state === "credentialsMissing" && status.passwordConfigured && status.keyConfigured) ||
    (status.revision !== null && (typeof status.revision !== "string" || !status.revision.trim())) ||
    (status.state === "configured" && (!status.revision || status.credentialStorage !== "system" ||
      status.passwordConfigured === false || status.keyConfigured === false))) throw Error("Invalid sync settings");
  const connection = readConnection(status.connection, status.state !== "configured");
  // Keep only the public status fields, even if a host echoes its request.
  const { revision, credentialStorage, state, syncAvailable, passwordConfigured, keyConfigured } = status;
  return { revision, connection, credentialStorage, state, syncAvailable, passwordConfigured, keyConfigured };
}

function readSavedStatus(value: unknown, expected: Connection): Status | null {
  try {
    const saved = readStatus(value);
    if (!saved.revision || saved.state === "unconfigured" || saved.state === "credentialStorageDisabled" ||
      saved.credentialStorage !== "system" || !matchesDestination(saved.connection, expected)) return null;
    return saved;
  } catch {
    return null;
  }
}

const errors: Record<string, string> = {
  notes_sync_invalid_endpoint: "Enter an HTTPS WebDAV address without embedded credentials, query or fragment.",
  notes_sync_invalid_username: "Enter the WebDAV username.",
  notes_sync_invalid_vault_id: "Enter a valid sync library ID.",
  notes_sync_invalid_password: "The cloud password is too long.",
  notes_sync_invalid_key: "Enter a valid ZNS1 recovery code.",
  notes_sync_settings_changed: "Cloud sync settings changed elsewhere. Refresh before saving again.",
  notes_sync_settings_busy: "Cloud sync settings are in use. Try again shortly.",
  notes_sync_settings_invalid: "Cloud sync settings could not be read safely. The saved files are kept.",
  notes_sync_credentials_disabled: "System credentials are disabled in this isolated profile.",
  notes_sync_credentials_unavailable: "System credential storage is unavailable. Your saved configuration is kept.",
  notes_sync_workspace_unavailable: "The current workspace is unavailable. Reopen cloud sync settings.",
};

async function sampleSyncStatus(command: string, { request }: { request: Record<string, unknown> }) {
  if (command !== "notes_sync_settings" || request.kind !== "status") throw Error("notes_sync_credentials_disabled");
  return { revision: null, connection: { endpoint: "", username: "", vaultId: "" },
    credentialStorage: "disabled", passwordConfigured: false, keyConfigured: false,
    state: "credentialStorageDisabled", syncAvailable: false };
}

export function NotesSyncTab({ getWorkspaceId, getSceneId, invoke, leaveGuard, isolated, showTitle = true }: {
  showTitle?: boolean;
  isolated?: boolean;
  leaveGuard?: { current: (() => Promise<boolean>) | null };
  getWorkspaceId?: () => string | undefined; getSceneId?: () => string; invoke?: Invoke;
}) {
  const native = isolated ? sampleSyncStatus : invoke;
  const workspaceId = getWorkspaceId?.();
  // Hosts may provide a fresh getter on each render. Only a changed workspace
  // or adapter should replace the draft, but pending work needs the latest getter.
  const getter = useRef(getWorkspaceId);
  useLayoutEffect(() => { getter.current = getWorkspaceId; }, [getWorkspaceId]);
  const currentWorkspace = useCallback(() => getter.current?.(), []);
  // Re-read host getters when a status refresh detects a scope change. Only
  // a different workspace should reload the connection and clear its draft.
  const [, refreshScope] = useReducer((count: number) => count + 1, 0);
  const [refresh, reload] = useReducer((count: number) => count + 1, 0);
  const [loaded, setStatus] = useState<{ workspaceId?: string; refresh: number; status: Status } | null>(null);
  const [unverified, setUnverified] = useState(false);
  const baseline = loaded && loaded.workspaceId === workspaceId && loaded.refresh === refresh ? loaded.status : null;
  const status = unverified ? null : baseline;
  const [connection, setConnection] = useState<Connection>({ endpoint: "", username: "", vaultId: "" });
  const [password, setPassword] = useState(""), [recovery, setRecovery] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const busy = settingsBusy || scheduleBusy;
  const [replacingCode, setReplacingCode] = useState(false);
  const [error, setError] = useState<{ message: string; restore?: boolean } | null>(null);
  const receiptAlert = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { if (unverified || error?.restore) receiptAlert.current?.focus(); }, [unverified, error]);
  const generation = useRef(0);
  const confirmingDiscard = useRef<symbol | null>(null);
  const [review, setReview] = useState<ReviewProgress>(null);
  const [discardFailed, setDiscardFailed] = useState(false);
  const reportReview = useCallback((progress: ReviewProgress) => {
    confirmingDiscard.current = null;
    setDiscardFailed(false);
    setReview(progress);
  }, []);
  const resetSecrets = useCallback(() => { setPassword(""); setRecovery(""); setShowRecovery(false); setReplacingCode(false); }, []);
  const fail = useCallback((value: unknown, restore = false) => {
    const code = String(value).replace(/^Error: /, "");
    const fallback = restore ? "Could not restore the selected settings on this device." : "Could not read or save cloud sync settings.";
    setError({ message: Object.hasOwn(errors, code) ? errors[code] : fallback, restore });
  }, []);
  const accept = useCallback((status: Status, saving = false) => {
    setStatus({ workspaceId, refresh, status });
    setConnection(status.connection);
    if (!saving || status.state === "configured") return resetSecrets();
    // A saved connection revision alone does not confirm either credential.
    // Keep local input when storage is unavailable, even if old flags are present.
    setShowRecovery(false);
    setReplacingCode(false);
    if (status.state === "credentialsMissing") {
      if (status.passwordConfigured) setPassword("");
      if (status.keyConfigured) setRecovery("");
    }
  }, [workspaceId, refresh, resetSecrets]);

  const reportScheduleWrite = useCallback((writing: boolean) => {
    if (writing) confirmingDiscard.current = null;
    setScheduleBusy(writing);
  }, []);

  useLayoutEffect(() => {
    const request = ++generation.current;
    resetSecrets();
    setStatus(null);
    setUnverified(false);
    setConnection({ endpoint: "", username: "", vaultId: "" });
    setError(null);
    if (!native || !workspaceId) {
      setSettingsBusy(false);
      fail("notes_sync_workspace_unavailable");
      return;
    }
    setSettingsBusy(true);
    void (async () => {
      try {
        const value = await native("notes_sync_settings", { request: { kind: "status", workspaceId } });
        if (generation.current === request && workspaceId === currentWorkspace()) accept(readStatus(value));
      } catch (error) {
        if (generation.current === request && workspaceId === currentWorkspace()) fail(error);
      } finally {
        if (generation.current === request) {
          if (workspaceId !== currentWorkspace()) reload();
          else setSettingsBusy(false);
        }
      }
    })();
    return () => { generation.current++; confirmingDiscard.current = null; };
  }, [workspaceId, native, currentWorkspace, resetSecrets, fail, accept]);

  async function action(kind: "save" | "newRecoveryCode" | "restore", target?: RestoreTarget) {
    if (busy || review || !native || !status || status.credentialStorage === "disabled") return;
    if (kind === "save" && replacingCode) return;
    if (kind === "restore" && (dirty || !target || !status.revision)) return;
    if (!workspaceId || workspaceId !== currentWorkspace()) { reload(); return; }
    confirmingDiscard.current = null;
    if (kind === "newRecoveryCode") {
      if (status.state === "configured" || status.keyConfigured) return;
      if (recovery && !replacingCode) {
        setReplacingCode(true);
        return;
      }
      setReplacingCode(false);
    }
    const request = ++generation.current;
    setSettingsBusy(true); setError(null);
    try {
      const settings = { expectedRevision: status.revision, connection: { ...connection }, password: password || null, recoveryCode: recovery || null };
      const value = await native("notes_sync_settings", { request: { kind, workspaceId, ...(kind === "save" ? { settings } : {}), ...(target ? { revision: target.revision, expectedRevision: status.revision } : {}) } });
      if (generation.current !== request) return;
      if (workspaceId !== currentWorkspace()) return;
      if (kind !== "newRecoveryCode") {
        // A completed write may already have changed the host. Do not reuse the
        // previous revision or clear the draft until the destination is verified.
        const saved = readSavedStatus(value, target?.connection ?? connection);
        if (saved) accept(saved, kind === "save");
        else {
          setShowRecovery(false);
          setUnverified(true);
          setError({ message: "Could not verify the saved sync destination. Refresh settings before continuing." });
        }
      } else {
        const code = (value as { recoveryCode?: unknown } | null)?.recoveryCode;
        if (typeof code !== "string" || !code.trim()) throw Error("Missing recovery code");
        setShowRecovery(false);
        setRecovery(code);
      }
    } catch (error) {
      if (generation.current === request && workspaceId === currentWorkspace()) fail(error, kind === "restore");
    } finally {
      if (generation.current === request) {
        if (workspaceId !== currentWorkspace()) reload();
        else setSettingsBusy(false);
      }
    }
  }

  const disabled = busy || !baseline || baseline.credentialStorage === "disabled";
  const dirty = baseline && (password || recovery || (["endpoint", "username", "vaultId"] as const).some(key => connection[key] !== baseline.connection[key]));
  async function confirmDiscard(reason: keyof typeof discardChoices) {
    if (busy || review === "applying" || confirmingDiscard.current !== null) return false;
    if (reason === "refresh") setReplacingCode(false);
    if (workspaceId !== currentWorkspace()) return reason === "refresh";
    if (!dirty && !review) return true;

    // A late answer must not discard edits or finish a newer prompt.
    const request = Symbol();
    confirmingDiscard.current = request;
    try {
      const message = review ? discardChoices[reason] : reason === "leave"
        ? "Leave cloud sync settings? Unsaved settings and any newly generated recovery code will be discarded."
        : "Refresh cloud sync settings? Unsaved settings and any newly generated recovery code will be discarded.";
      const discard = await window.confirm(t(message));
      if (confirmingDiscard.current !== request) return false;
      if (review) {
        setDiscardFailed(false);
        return scopeCurrent() && discard === true;
      }
      return workspaceId !== currentWorkspace() ? reason === "refresh" : discard === true;
    } catch {
      if (confirmingDiscard.current !== request) return false;
      if (review) {
        setDiscardFailed(true);
        return false;
      }
      if (workspaceId !== currentWorkspace()) return reason === "refresh";
      setError({ message: reason === "leave"
        ? "Could not confirm leaving. Your unsaved settings are kept."
        : "Could not confirm the refresh. Your unsaved settings are kept." });
      return false;
    } finally {
      if (confirmingDiscard.current === request) confirmingDiscard.current = null;
    }
  }

  async function refreshSettings() {
    if (await confirmDiscard("refresh")) reload();
  }

  // A clean form, including the initial status read, can close synchronously.
  useImperativeHandle(dirty || review || (busy && baseline) ? leaveGuard : null, () => () => confirmDiscard("leave"));

  const scene = getSceneId?.() || "programming";
  const previousScene = useRef(scene);
  useLayoutEffect(() => {
    if (scene === previousScene.current) return;
    previousScene.current = scene;
    // Keep the workspace draft, but require a fresh reveal or confirmation.
    setShowRecovery(false);
    setReplacingCode(false);
    confirmingDiscard.current = null;
  }, [scene]);
  const scopeCurrent = () => workspaceId === currentWorkspace() && (getSceneId?.() || "programming") === scene;
  const partial = status?.credentialStorage === "system" && status.state === "credentialsMissing" &&
    (status.passwordConfigured || status.keyConfigured);
  let message = error ? "Cloud sync status is unavailable." : "Loading…";
  if (status) message = statusLabels[status.state];
  if (status?.syncAvailable && status.state === "configured") message = "Configuration and credentials are saved.";
  if (partial) message = status.passwordConfigured ? "Recovery key is missing." : "Cloud password is missing.";
  const credentialsDisabled = status?.credentialStorage === "disabled" || status?.state === "credentialStorageDisabled";
  return <section className="settings-section notes-sync-tab" aria-label={t("Notes cloud sync")}>
    {showTitle && <h2 className="settings-section-title">{t("Notes cloud sync")}</h2>}
    {status && !credentialsDisabled && <p className="ui-muted">{t(status.syncAvailable ? "Saving settings never starts sync. Use Sync now to review the destination and sync saved notes." : "Saving these settings does not connect to WebDAV or upload notes. The sync task is not connected yet.")}</p>}
    {!error?.restore && <p role="status">{t(settingsBusy ? "Loading…" : message)}</p>}
    {credentialsDisabled && <p className="ui-muted">{t("Sync settings are read-only here. You can still edit notes locally.")}</p>}
    {dirty && !unverified && <p className="ui-muted">{t("Cloud sync settings have unsaved changes.")}</p>}
    {error && <p role="alert" tabIndex={-1} ref={receiptAlert}>{t(error.message)}</p>}
    {review && <p className="ui-muted">{t("Save your conflict choices or close the review before changing the connection.")}</p>}
    <form onSubmit={event => { event.preventDefault(); void action("save"); }}>
      <fieldset disabled={disabled || Boolean(review)} onChange={() => {
        confirmingDiscard.current = null;
        setReplacingCode(false);
      }}>
        {([ ["endpoint", "WebDAV address"], ["username", "WebDAV username"], ["vaultId", "Sync library ID"] ] as const).map(([key, label]) =>
          <label className="settings-row" key={key}>
            <span className="settings-label">{t(label)}</span>
            <input className="ui-input" value={connection[key]} readOnly={unverified} autoComplete="off" translate="no" onChange={event => setConnection(current => ({ ...current, [key]: event.target.value }))} />
          </label>)}
        <p className="ui-muted">{t("Use the same library ID and recovery code on another device. Create a recovery code only for a new cloud library.")}</p>
        <label className="settings-row"><span className="settings-label">{t("Cloud password")}</span>
          <input className="ui-input" type="password" value={password} readOnly={unverified} autoComplete="new-password" onChange={event => setPassword(event.target.value)} /></label>
        <label className="settings-row"><span className="settings-label">{t("Recovery code")}</span>
          <input className="ui-input" type={showRecovery ? "text" : "password"} value={recovery} readOnly={unverified} autoComplete="off" translate="no" onChange={event => setRecovery(event.target.value)} /></label>
        <label><input type="checkbox" checked={showRecovery} onChange={event => setShowRecovery(event.target.checked)} /> {t("Show recovery code")}</label>
        <button type="button" className="ui-button ui-button--secondary"
          disabled={unverified || status?.state === "configured" || status?.keyConfigured}
          onClick={() => replacingCode ? setReplacingCode(false) : void action("newRecoveryCode")}>
          {t(replacingCode ? "Cancel" : "Create recovery code")}
        </button>
        {replacingCode && <>
          <p role="alert">{t("A new code will replace the unsaved recovery code in this form. Keep a copy of the current code before continuing.")}</p>
          <button type="button" className="ui-button ui-button--secondary"
            onClick={() => void action("newRecoveryCode")}>{t("Confirm replacement")}</button>
        </>}
        <p className="ui-muted">{t("Keep your recovery code safely. Stored passwords and recovery codes are never shown again. Blank fields keep stored credentials only when the connection details are unchanged.")}</p>
        {partial && <p>{t(status.passwordConfigured ? "Cloud password is stored." : "Recovery key is stored.")}</p>}
        {!partial && status?.credentialStorage === "system" && status.state !== "credentialsUnavailable" &&
          typeof status.passwordConfigured === "boolean" && typeof status.keyConfigured === "boolean" && <p>{t(status.passwordConfigured ? "Cloud password is stored." : "Cloud password is missing.")} {t(status.keyConfigured ? "Recovery key is stored." : "Recovery key is missing.")}</p>}
        <button type="submit" className="ui-button ui-button--primary" disabled={unverified || replacingCode}>{t("Save cloud sync settings")}</button>
      </fieldset>
    </form>
    <button type="button" className="ui-button ui-button--secondary" disabled={busy || review === "applying"} onClick={() => void refreshSettings()}>{t("Refresh")}</button>
    {status?.revision && workspaceId && native && <NotesSyncHistory key={status.revision} workspace={workspaceId}
      current={status.connection} invoke={native} disabled={disabled || Boolean(dirty || review)}
      restore={target => action("restore", target)} />}
    {status?.syncAvailable && <NotesSyncRunControl workspaceId={workspaceId} sceneId={scene} revision={status.revision} connection={status.connection}
      reviewGuard={{ report: reportReview, confirmClose: () => confirmDiscard("closeReview"), failed: discardFailed }}
      ready={status.state === "configured" && !disabled && !dirty} getWorkspaceId={currentWorkspace} getSceneId={getSceneId} onRefreshSettings={refreshScope} invoke={native} />}
    {status?.syncAvailable && status.revision && workspaceId && native && <NotesSyncSchedule
      key={JSON.stringify([workspaceId, scene, status.revision])}
      workspaceId={workspaceId} sceneId={scene} revision={status.revision}
      ready={status.state === "configured" && !disabled && !dirty} invoke={native}
      settingsBusy={settingsBusy} onWritingChange={reportScheduleWrite}
      current={scopeCurrent} onScopeChange={refreshScope} />}
  </section>;
}
