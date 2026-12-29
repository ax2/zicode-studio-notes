import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { NotesSyncRunControl } from "./NotesSyncRunControl";
import { NotesSyncSchedule } from "./NotesSyncSchedule";
import { NotesSyncHistory } from "./NotesSyncHistory";

type Connection = { endpoint: string; username: string; vaultId: string };
type Status = {
  revision: string | null; connection: Connection;
  credentialStorage: "system" | "disabled";
  passwordConfigured: boolean; keyConfigured: boolean;
  state: string; syncAvailable: boolean;
};
type Invoke = (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;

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
    (status.revision !== null && (typeof status.revision !== "string" || !status.revision)) ||
    (status.state === "configured" && !status.revision) ||
    typeof status.connection?.endpoint !== "string" || typeof status.connection.username !== "string" ||
    typeof status.connection.vaultId !== "string") throw Error("Invalid sync settings");
  return status as Status;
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

export function NotesSyncTab({ getWorkspaceId, getSceneId, invoke }: {
  getWorkspaceId?: () => string | undefined; getSceneId?: () => string; invoke?: Invoke;
}) {
  const native = invoke;
  const workspaceId = getWorkspaceId?.();
  // Hosts may provide a fresh getter on each render. Only a changed workspace
  // or adapter should replace the draft, but pending work needs the latest getter.
  const getter = useRef(getWorkspaceId);
  useLayoutEffect(() => { getter.current = getWorkspaceId; }, [getWorkspaceId]);
  const currentWorkspace = useCallback(() => getter.current?.(), []);
  const [refresh, reload] = useReducer((count: number) => count + 1, 0);
  const [loaded, setStatus] = useState<{ workspaceId?: string; status: Status } | null>(null);
  const status = loaded && loaded.workspaceId === workspaceId ? loaded.status : null;
  const [connection, setConnection] = useState<Connection>({ endpoint: "", username: "", vaultId: "" });
  const [password, setPassword] = useState(""), [recovery, setRecovery] = useState("");
  const [showRecovery, setShowRecovery] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const confirmingRefresh = useRef<number | null>(null);
  const resetSecrets = useCallback(() => { setPassword(""); setRecovery(""); setShowRecovery(false); }, []);
  const fail = useCallback((value: unknown) => {
    const code = String(value).replace(/^Error: /, "");
    setError(t(Object.hasOwn(errors, code) ? errors[code] : "Could not read or save cloud sync settings."));
  }, []);
  const accept = useCallback((value: unknown) => {
    const status = readStatus(value);
    setStatus({ workspaceId, status });
    setConnection(status.connection);
    resetSecrets();
  }, [workspaceId, resetSecrets]);

  useLayoutEffect(() => {
    const request = ++generation.current;
    resetSecrets();
    setStatus(null);
    setConnection({ endpoint: "", username: "", vaultId: "" });
    setError("");
    if (!native || !workspaceId) {
      setBusy(false);
      fail("notes_sync_workspace_unavailable");
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        const value = await native("notes_sync_settings", { request: { kind: "status", workspaceId } });
        if (generation.current === request && workspaceId === currentWorkspace()) accept(value);
      } catch (error) {
        if (generation.current === request && workspaceId === currentWorkspace()) fail(error);
      } finally {
        if (generation.current === request) {
          if (workspaceId !== currentWorkspace()) reload();
          else setBusy(false);
        }
      }
    })();
    return () => { generation.current++; confirmingRefresh.current = null; };
  }, [workspaceId, native, refresh, currentWorkspace, resetSecrets, fail, accept]);

  async function action(kind: "save" | "newRecoveryCode" | "restore", revision?: string) {
    if (busy || !native || !status || status.credentialStorage === "disabled") return;
    if (kind === "restore" && (dirty || !revision || !status.revision)) return;
    if (!workspaceId || workspaceId !== currentWorkspace()) { reload(); return; }
    const request = ++generation.current;
    setBusy(true); setError("");
    try {
      const settings = { expectedRevision: status.revision, connection, password: password || null, recoveryCode: recovery || null };
      const value = await native("notes_sync_settings", { request: { kind, workspaceId, ...(kind === "save" ? { settings } : {}), ...(kind === "restore" ? { revision, expectedRevision: status.revision } : {}) } });
      if (generation.current !== request) return;
      if (workspaceId !== currentWorkspace()) return;
      if (kind !== "newRecoveryCode") accept(value);
      else {
        const code = (value as { recoveryCode?: unknown } | null)?.recoveryCode;
        if (typeof code !== "string" || !code.trim()) throw Error("Missing recovery code");
        setRecovery(code);
      }
    } catch (error) {
      if (generation.current === request && workspaceId === currentWorkspace()) fail(error);
    } finally {
      if (generation.current === request) {
        if (workspaceId !== currentWorkspace()) reload();
        else setBusy(false);
      }
    }
  }

  const disabled = busy || !status || status.credentialStorage === "disabled";
  const dirty = status && (password || recovery || (["endpoint", "username", "vaultId"] as const).some(key => connection[key] !== status.connection[key]));
  async function refreshSettings() {
    if (busy || confirmingRefresh.current !== null) return;
    if (!dirty || workspaceId !== currentWorkspace()) {
      reload();
      return;
    }

    const request = generation.current;
    confirmingRefresh.current = request;
    try {
      const discard = await window.confirm(
        t("Refresh cloud sync settings? Unsaved settings and any newly generated recovery code will be discarded."),
      );
      if (request !== generation.current) return;
      if (discard || workspaceId !== currentWorkspace()) reload();
    } catch {
      if (request !== generation.current) return;
      if (workspaceId !== currentWorkspace()) reload();
      else {
        setError(t("Could not confirm the refresh. Your unsaved settings are kept."));
      }
    } finally {
      if (confirmingRefresh.current === request) confirmingRefresh.current = null;
    }
  }

  const scene = getSceneId?.() || "programming";
  return <section className="settings-section notes-sync-tab" aria-label={t("Notes cloud sync")}>
    <h2 className="settings-section-title">{t("Notes cloud sync")}</h2>
    <p className="ui-muted">{t(status?.syncAvailable ? "Saving settings never starts sync. Use Sync now to review the destination and sync saved notes." : "Saving these settings does not connect to WebDAV or upload notes. The sync task is not connected yet.")}</p>
    <p role="status">{busy ? t("Loading...") : status ? t(status.syncAvailable && status.state === "configured" ? "Configuration and credentials are saved." : statusLabels[status.state] ?? "Could not read or save cloud sync settings.") : t(error ? "Cloud sync status is unavailable." : "Loading...")}</p>
    {dirty && <p className="ui-muted">{t("Cloud sync settings have unsaved changes.")}</p>}
    {error && <p role="alert">{error}</p>}
    <form onSubmit={event => { event.preventDefault(); void action("save"); }}>
      <fieldset disabled={disabled}>
        {([ ["endpoint", "WebDAV address"], ["username", "WebDAV username"], ["vaultId", "Sync library ID"] ] as const).map(([key, label]) =>
          <label className="settings-row" key={key}>
            <span className="settings-label">{t(label)}</span>
            <input className="ui-input" value={connection[key]} autoComplete="off" translate="no" onChange={event => setConnection(current => ({ ...current, [key]: event.target.value }))} />
          </label>)}
        <p className="ui-muted">{t("Use the same library ID and recovery code on another device. Create a recovery code only for a new cloud library.")}</p>
        <label className="settings-row"><span className="settings-label">{t("Cloud password")}</span>
          <input className="ui-input" type="password" value={password} autoComplete="new-password" onChange={event => setPassword(event.target.value)} /></label>
        <label className="settings-row"><span className="settings-label">{t("Recovery code")}</span>
          <input className="ui-input" type={showRecovery ? "text" : "password"} value={recovery} autoComplete="off" translate="no" onChange={event => setRecovery(event.target.value)} /></label>
        <label><input type="checkbox" checked={showRecovery} onChange={event => setShowRecovery(event.target.checked)} /> {t("Show recovery code")}</label>
        <button type="button" className="ui-button ui-button--secondary" disabled={status?.keyConfigured} onClick={() => void action("newRecoveryCode")}>{t("Create recovery code")}</button>
        <p className="ui-muted">{t("Keep your recovery code safely. Stored passwords and recovery codes are never shown again. Blank fields keep stored credentials only when the connection details are unchanged.")}</p>
        {status?.credentialStorage === "system" && status.state !== "credentialsUnavailable" && <p>{t(status.passwordConfigured ? "Cloud password is stored." : "Cloud password is missing.")} {t(status.keyConfigured ? "Recovery key is stored." : "Recovery key is missing.")}</p>}
        <button type="submit" className="ui-button ui-button--primary">{t("Save cloud sync settings")}</button>
      </fieldset>
    </form>
    <button type="button" className="ui-button ui-button--secondary" disabled={busy} onClick={() => void refreshSettings()}>{t("Refresh")}</button>
    {status?.revision && workspaceId && native && <NotesSyncHistory key={status.revision} workspace={workspaceId}
      current={status.connection} invoke={native} disabled={disabled || Boolean(dirty)}
      restore={revision => void action("restore", revision)} />}
    {status?.syncAvailable && <NotesSyncRunControl workspaceId={workspaceId} revision={status.revision} connection={status.connection}
      ready={status.state === "configured" && !disabled && !dirty} getWorkspaceId={currentWorkspace} getSceneId={getSceneId} onRefreshSettings={reload} invoke={native} />}
    {status?.syncAvailable && status.revision && workspaceId && native && <NotesSyncSchedule
      key={JSON.stringify([workspaceId, scene, status.revision])}
      workspaceId={workspaceId} sceneId={scene} revision={status.revision}
      ready={status.state === "configured" && !disabled && !dirty} invoke={native}
      current={() => workspaceId === currentWorkspace() && (getSceneId?.() || "programming") === scene} />}
  </section>;
}
