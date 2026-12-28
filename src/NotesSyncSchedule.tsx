import { useEffect, useState } from "react";
import { t } from "@zicode/studio-sdk";

type Mode = "off" | "paused" | "enabled";
type Policy = { generation: string; mode: Mode; intervalMinutes: number; revision: string; scene: string };
type Props = {
  workspaceId: string; sceneId: string; revision: string; ready: boolean; current: () => boolean;
  invoke: (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;
};

export function NotesSyncSchedule({ workspaceId, sceneId, revision, ready, current, invoke }: Props) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [minutes, setMinutes] = useState(30);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let active = true;
    void invoke("notes_sync_settings", { request: { kind: "scheduleStatus", workspaceId, sceneId } })
      .then(value => {
        if (!active) return;
        const saved = value as Policy | null;
        if (saved && (saved.revision !== revision || saved.scene !== sceneId)) throw Error();
        setPolicy(saved);
        setMinutes(saved?.intervalMinutes ?? 30);
        setBusy(false);
      }).catch(() => { if (active) setError(t("Refresh settings to check periodic sync.")); });
    return () => { active = false; };
  }, [workspaceId, sceneId, revision, invoke]);
  useEffect(() => { if (!ready) setConfirm(false); }, [ready]);

  async function change(mode: Mode) {
    if (busy || !current() || (mode === "enabled" && (!confirm || !ready))) return;
    setBusy(true);
    setError("");
    setConfirm(false);
    try {
      const change = { mode, revision, expectedGeneration: policy?.generation ?? null,
        intervalMinutes: mode === "enabled" ? minutes : policy?.intervalMinutes, confirmed: mode === "enabled" };
      const saved = await invoke("notes_sync_settings", { request: { kind: "setSchedule", workspaceId, sceneId, change } }) as Policy;
      if (!current()) return;
      setPolicy(saved);
      setMinutes(saved.intervalMinutes);
    } catch (reason) {
      setError(t(String(reason) === "notes_sync_schedule_confirmation_required"
        ? "Sync once successfully with this library before enabling periodic sync."
        : "Refresh settings to check periodic sync."));
    } finally { setBusy(false); }
  }
  const enabled = policy?.mode === "enabled";
  return <section className="settings-section" aria-label={t("Periodic sync")}>
    <h3 className="settings-section-title">{t("Periodic sync")}</h3>
    {!busy && <p role="status">{enabled ? t("Periodic sync is on.") : policy?.mode === "paused" ? t("Periodic sync is paused.") : t("Periodic sync is off.")}</p>}
    <p className="ui-muted">{t("While this workspace is open, Studio periodically downloads and uploads saved notes. Sync manually once before enabling.")}</p>
    <label className="settings-row"><span className="settings-label">{t("Interval in minutes")}</span>
      <select className="ui-input" value={minutes} disabled={busy || !ready || enabled}
        onChange={event => { setMinutes(Number(event.target.value)); setConfirm(false); }}>
        {[15, 30, 60, 240].map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <div className="settings-row">
      {!enabled && <button type="button" className="ui-button ui-button--secondary" disabled={busy || !ready}
        onClick={() => confirm ? void change("enabled") : setConfirm(true)}>
        {t(confirm ? "Confirm periodic downloads and uploads" : "Enable periodic sync")}</button>}
      {confirm && <button type="button" className="ui-button ui-button--ghost" onClick={() => setConfirm(false)}>{t("Cancel")}</button>}
      {enabled && <button type="button" className="ui-button ui-button--secondary" disabled={busy} onClick={() => void change("paused")}>{t("Pause periodic sync")}</button>}
      {policy && policy.mode !== "off" && <button type="button" className="ui-button ui-button--ghost" disabled={busy} onClick={() => void change("off")}>{t("Turn off periodic sync")}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
