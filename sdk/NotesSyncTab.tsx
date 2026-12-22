import { useEffect, useState } from "react";
import { getLocale, t } from "./i18n";

// This adapter can read a status from an injected test host, never credentials.
type Status = { state: string; connection?: { endpoint?: string } };
type Host = { __TAURI__?: { core?: { invoke?: (command: string, args: unknown) => Promise<Status> } } };
export function NotesSyncTab({ getWorkspaceId }: { getWorkspaceId?: () => string | undefined; getSceneId?: () => string }) {
  const [status, setStatus] = useState<Status>();
  const workspaceId = getWorkspaceId?.();
  useEffect(() => {
    let current = true;
    const read = (globalThis as Host).__TAURI__?.core?.invoke;
    if (read && workspaceId) void read("notes_sync_settings", { request: { kind: "status", workspaceId } })
      .then(value => { if (current) setStatus(value); }, () => { if (current) setStatus(undefined); });
    return () => { current = false; };
  }, [workspaceId]);
  return <>
    <p>{getLocale() === "zh-CN" ? "独立调试使用本地数据。云同步请在桌面端配置。" : "Local development only. Configure cloud sync in Studio Desktop."}</p>
    {status && <>
      {status.state === "unconfigured" && <p>{t("Cloud sync is not configured.")}</p>}
      <label>{t("WebDAV address")}<input value={status.connection?.endpoint ?? ""} readOnly /></label>
    </>}
  </>;
}
