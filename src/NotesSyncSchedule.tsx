import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";

type Mode = "off" | "paused" | "enabled";
type Policy = { generation: string; mode: Mode; intervalMinutes: number; revision: string; scene: string };
type Props = {
  workspaceId: string; sceneId: string; revision: string; ready: boolean; current: () => boolean;
  onScopeChange: () => void;
  settingsBusy: boolean;
  onWritingChange: (writing: boolean) => void;
  invoke: (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;
};

const intervals = [15, 30, 60, 240];

function readPolicy(value: unknown, scene: string, revision: string): Policy {
  const saved = value as Partial<Policy> | null;
  if (!saved || saved.scene !== scene || saved.revision !== revision ||
    typeof saved.generation !== "string" || !saved.generation ||
    !["enabled", "paused", "off"].includes(saved.mode ?? "") ||
    typeof saved.intervalMinutes !== "number" || !intervals.includes(saved.intervalMinutes)) {
    throw Error("Invalid schedule");
  }
  return saved as Policy;
}

export function NotesSyncSchedule({
  workspaceId, sceneId, revision, ready, current, onScopeChange, invoke, settingsBusy, onWritingChange,
}: Props) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [minutes, setMinutes] = useState(30);
  const [pending, setPending] = useState<"read" | "write" | null>("read");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const generation = useRef(0);
  const checkScope = useRef(current);
  // A read may be abandoned. Only a write holds the settings leave guard,
  // and only for the lifetime of this workspace, scene and revision.
  useLayoutEffect(() => {
    if (pending !== "write") return;
    onWritingChange(true);
    return () => onWritingChange(false);
  }, [pending, onWritingChange]);
  useLayoutEffect(() => {
    // A host rerender can replace the getter during a pending read or write.
    checkScope.current = current;
    if (!current()) onScopeChange();
  });
  const readSchedule = useCallback(() => {
    const request = ++generation.current;
    setPending("read");
    setError("");
    setConfirm(false);
    setPolicy(null);
    void (async () => {
      try {
        const value = await invoke("notes_sync_settings", { request: { kind: "scheduleStatus", workspaceId, sceneId } });
        if (request !== generation.current) return;
        if (!checkScope.current()) throw Error();
        // Only an explicit null means no policy has been granted.
        const saved = value === null ? null : readPolicy(value, sceneId, revision);
        setPolicy(saved);
        setMinutes(saved?.intervalMinutes ?? 30);
      } catch {
        if (request === generation.current) setError("Periodic sync status is unavailable.");
      } finally {
        if (request === generation.current) setPending(null);
      }
    })();
  }, [workspaceId, sceneId, revision, invoke]);
  useEffect(() => {
    readSchedule();
    return () => { generation.current++; };
  }, [readSchedule]);
  useEffect(() => { if (!ready) setConfirm(false); }, [ready]);

  async function change(mode: Mode) {
    if (pending || settingsBusy || error || (mode === "enabled" && (!confirm || !ready))) return;
    if (!current()) { onScopeChange(); return; }
    const request = ++generation.current;
    setPending("write");
    setConfirm(false);
    try {
      const change = { mode, revision, expectedGeneration: policy?.generation ?? null,
        intervalMinutes: mode === "enabled" ? minutes : policy?.intervalMinutes, confirmed: mode === "enabled" };
      const value = await invoke("notes_sync_settings", { request: { kind: "setSchedule", workspaceId, sceneId, change } });
      if (request !== generation.current) return;
      const saved = readPolicy(value, sceneId, revision);
      if (!checkScope.current() || saved.mode !== mode || saved.intervalMinutes !== change.intervalMinutes) throw Error();
      setPolicy(saved);
      setMinutes(saved.intervalMinutes);
    } catch (reason) {
      if (request !== generation.current) return;
      // A lost receipt does not prove the old schedule is still active.
      setPolicy(null);
      setError(String(reason).replace(/^Error: /, "") === "notes_sync_schedule_confirmation_required"
        ? "Sync once successfully with this library before enabling periodic sync."
        : "Periodic sync status is unavailable.");
    } finally {
      if (request === generation.current) setPending(null);
    }
  }
  const enabled = policy?.mode === "enabled";
  return <section className="settings-section" aria-label={t("Periodic sync")}>
    <h3 className="settings-section-title">{t("Periodic sync")}</h3>
    {pending ? <p role="status">{t(pending === "write" ? "Updating periodic sync. Wait before leaving or refreshing." : "Loading…")}</p> : error ? <>
      <p role="alert">{t(error)}</p>
      <button type="button" className="ui-button ui-button--secondary" onClick={readSchedule}>{t("Retry")}</button>
    </> : <>
      <p role="status">{enabled ? t("Periodic sync is on.") : policy?.mode === "paused" ? t("Periodic sync is paused.") : t("Periodic sync is off.")}</p>
      <p className="ui-muted">{t("While this workspace is open, Studio periodically downloads and uploads saved notes. Sync manually once before enabling.")}</p>
      <label className="settings-row"><span className="settings-label">{t("Interval in minutes")}</span>
        <select className="ui-input" value={minutes} disabled={!ready || enabled}
          onChange={event => { setMinutes(Number(event.target.value)); setConfirm(false); }}>
          {intervals.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <div className="settings-row">
        {!enabled && <button type="button" className="ui-button ui-button--secondary" disabled={!ready}
          onClick={() => confirm ? void change("enabled") : setConfirm(true)}>
          {t(confirm ? "Confirm periodic downloads and uploads" : "Enable periodic sync")}</button>}
        {confirm && <button type="button" className="ui-button ui-button--ghost" onClick={() => setConfirm(false)}>{t("Cancel")}</button>}
        {enabled && <button type="button" className="ui-button ui-button--secondary" disabled={settingsBusy} onClick={() => void change("paused")}>{t("Pause periodic sync")}</button>}
        {policy && policy.mode !== "off" && <button type="button" className="ui-button ui-button--ghost" disabled={settingsBusy} onClick={() => void change("off")}>{t("Turn off periodic sync")}</button>}
      </div>
    </>}
  </section>;
}
