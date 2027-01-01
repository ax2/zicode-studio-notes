import { useState } from "react";
import { t } from "@zicode/studio-sdk";
import { readConnection, type Connection } from "./notes-sync-connection";

export type RestoreTarget = { revision: string; connection: Connection };
type Entry = RestoreTarget & { archivedAt: number };

function readHistory(value: unknown): Entry[] {
  if (!Array.isArray(value)) throw Error("Invalid history");
  const revisions = new Set<string>();
  // A restore identifies the preview by revision alone. Never pick the first of two matches.
  return value.map((entry: Partial<Entry> | null) => {
    const { revision, archivedAt, connection } = entry ?? {};
    if (typeof revision !== "string" || !revision.trim() || revisions.has(revision) ||
      typeof archivedAt !== "number" || !Number.isFinite(new Date(archivedAt).getTime())) throw Error("Invalid history entry");
    revisions.add(revision);
    return { revision, archivedAt, connection: readConnection(connection) };
  });
}

type Props = {
  workspace: string;
  current: Connection;
  invoke: (command: string, args: { request: Record<string, unknown> }) => Promise<unknown>;
  disabled: boolean;
  restore: (target: RestoreTarget) => Promise<void>;
};

export function NotesSyncHistory({ workspace, current, invoke, disabled, restore }: Props) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [failed, setFailed] = useState(false);
  async function open() {
    setLoading(true);
    setFailed(false);
    try {
      const result = await invoke("notes_sync_settings", { request: { kind: "history", workspaceId: workspace } });
      setEntries(readHistory(result));
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }
  function close() { setSelected(null); setEntries(null); }
  async function confirmRestore() {
    if (!selected || disabled || restoring) return;
    setRestoring(true);
    try { await restore(selected); }
    finally { setRestoring(false); }
  }
  return <section aria-label={t("Sync settings history")}>
    <button type="button" className="ui-button ui-button--secondary" aria-expanded={entries !== null} disabled={loading || restoring}
      onClick={() => entries === null ? void open() : close()}>{t("Sync settings history")}</button>
    {failed && <p role="alert">{t("Could not load sync settings history.")}</p>}
    {entries?.length === 0 && <p>{t("No earlier sync settings.")}</p>}
    {entries && entries.length > 0 && <label className="settings-row">{t("Archived settings")}
      <select className="ui-input" value={selected?.revision ?? ""} disabled={restoring} onChange={event => {
        if (!restoring) setSelected(entries.find(entry => entry.revision === event.target.value) ?? null);
      }}>
        <option value="">{t("Select a version to preview")}</option>
        {entries.map(entry => <option key={entry.revision} value={entry.revision}>{new Date(entry.archivedAt).toLocaleString()} · {entry.connection.endpoint} · {entry.revision.slice(0, 8)}</option>)}
      </select></label>}
    {selected && <section aria-label={t("Review local restore")}>
      <table><thead><tr><th>{t("Setting")}</th><th>{t("Current settings")}</th><th>{t("Restore target")}</th></tr></thead>
        <tbody>{([["endpoint","WebDAV address"],["username","WebDAV username"],["vaultId","Sync library ID"]] as const).map(([key,label]) =>
          <tr key={key}><th scope="row">{t(label)}</th><td>{current[key]}</td><td>{selected.connection[key]}</td></tr>)}</tbody></table>
      {restoring ? <p role="status">{t("Restoring these settings on this device…")}</p> :
        <p>{t("Restore this connection and its stored credential references on this device? Sync will start only when you request it.")}</p>}
      <button type="button" className="ui-button ui-button--secondary" disabled={restoring} onClick={() => setSelected(null)}>{t("Cancel")}</button>
      <button type="button" className="ui-button ui-button--primary" disabled={disabled || restoring} onClick={() => void confirmRestore()}>{t("Confirm local restore")}</button>
    </section>}
  </section>;
}
