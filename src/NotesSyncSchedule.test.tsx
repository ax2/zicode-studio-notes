import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { NotesSyncTab } from "./NotesSyncTab";
import { NotesSyncSchedule } from "./NotesSyncSchedule";

const connection = { endpoint: "https://fixture.invalid/dav/", username: "sample", vaultId: "local-notes" };
const configured = { revision: "rev", connection, credentialStorage: "system", state: "configured",
  passwordConfigured: true, keyConfigured: true, syncAvailable: true };
const archived = { connection: { ...connection, vaultId: "travel" }, revision: "previous", archivedAt: 1700000000000 };
const writeButtons = {
  enabled: "Confirm periodic downloads and uploads",
  paused: "Pause periodic sync",
  off: "Turn off periodic sync",
};

beforeEach(() => { setLocale("en"); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function host(initial = "enabled", loading?: Promise<unknown>) {
  const scope = { workspace: "workspace-a", scene: "programming" };
  const guard: { current: (() => Promise<boolean>) | null } = { current: null };
  const writes: Array<(result?: unknown) => void> = [];
  const calls: string[] = [];
  const invoke = vi.fn(async (command, { request }) => {
    if (command === "notes_sync_task") return { runId: null, state: "idle", running: false, conflictCount: 0, retryAfterSeconds: null };
    calls.push(request.kind);
    const policy = { generation: "g1", mode: initial, intervalMinutes: 30, revision: "rev", scene: request.sceneId };
    if (request.kind === "status") return configured;
    if (request.kind === "scheduleStatus") return loading ?? policy;
    if (request.kind === "history") return [archived];
    const result = request.kind === "setSchedule" ? { ...policy, mode: request.change.mode, generation: "g2" }
      : request.kind === "restore" ? { ...configured, ...archived } : configured;
    return await new Promise(resolve => writes.push((value = result) => resolve(value)));
  });
  const tab = () => <NotesSyncTab invoke={invoke} getWorkspaceId={() => scope.workspace}
    getSceneId={() => scope.scene} leaveGuard={guard} />;
  const view = render(tab());
  const button = (label: string) => view.getByText(label) as HTMLButtonElement;
  const chooseHistory = async () => {
    fireEvent.click(await view.findByText("Sync settings history"));
    fireEvent.change(await view.findByLabelText("Archived settings"), { target: { value: archived.revision } });
    return button("Confirm local restore");
  };
  return { view, button, chooseHistory, scope, guard, calls, writes, rerender: () => view.rerender(tab()) };
}

it.each(["enabled", "paused", "off"] as const)("waits for %s before refreshing, leaving or changing the destination", async mode => {
  const { view, button, chooseHistory, guard, calls, writes } = host(mode === "enabled" ? "off" : "enabled");
  const restore = await chooseHistory();
  if (mode === "enabled") fireEvent.click(button("Enable periodic sync"));
  fireEvent.click(button(writeButtons[mode]));
  expect(guard.current).toBeTypeOf("function");
  expect(await guard.current!()).toBe(false);
  expect(restore.disabled).toBe(true);
  expect(button("Refresh").disabled).toBe(true);
  expect(button("Save cloud sync settings").matches(":disabled")).toBe(true);
  fireEvent.submit(view.container.querySelector("form")!);
  fireEvent.click(button("Refresh"));
  fireEvent.click(restore);
  expect(calls).toEqual(["status", "scheduleStatus", "history", "setSchedule"]);
  await act(async () => { writes[0](); });
  await view.findByText("Periodic sync is " + (mode === "enabled" ? "on" : mode) + ".");
  expect(guard.current).toBeNull();
  expect(button("Refresh").disabled).toBe(false);
  expect(restore.disabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["save", "restore"])("cannot pause or turn off while a connection %s is in progress", async op => {
  const { button, view, chooseHistory, writes, calls } = host();
  await view.findByText("Periodic sync is on.");
  fireEvent.click(op === "save" ? button("Save cloud sync settings") : await chooseHistory());
  for (const mode of ["paused", "off"] as const) {
    const action = button(writeButtons[mode]);
    expect(action.disabled).toBe(true);
    fireEvent.click(action);
  }
  expect(calls).not.toContain("setSchedule");
  await act(async () => { writes[0](); });
  if (op === "restore") {
    // The fixture still offers the old revision's schedule. It must not
    // become an actionable policy for the restored connection.
    await view.findByText("Periodic sync status is unavailable.");
    expect(view.queryByText(writeButtons.paused)).toBeNull();
    expect(button("Retry").disabled).toBe(false);
  } else {
    await waitFor(() => expect(button(writeButtons.paused).disabled).toBe(false));
  }
  expect(button("Refresh").disabled).toBe(false);
});

it("uses the latest scope check without restarting a pending read and retries only on request", async () => {
  const policy = { generation: "first", mode: "enabled", intervalMinutes: 30, revision: "rev", scene: "programming" };
  let resolve!: (value: unknown) => void;
  const pending = new Promise(done => { resolve = done; });
  const invoke = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(policy);
  const onScopeChange = vi.fn(), onWritingChange = vi.fn();
  const panel = (current: () => boolean) => <NotesSyncSchedule
    workspaceId="workspace-a" sceneId={policy.scene} revision={policy.revision} ready settingsBusy={false}
    {...{ current, invoke, onScopeChange, onWritingChange }} />;
  const view = render(panel(() => true));
  let valid = true;
  view.rerender(panel(() => valid));
  valid = false;
  await act(async () => { resolve(policy); });
  expect(view.getByRole("alert").textContent).toContain("Periodic sync status is unavailable.");
  expect(invoke).toHaveBeenCalledOnce();
  valid = true;
  fireEvent.click(view.getByText("Retry"));
  await view.findByText("Periodic sync is on.");
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(onWritingChange).not.toHaveBeenCalled();
});

it("leaves while only reading and releases a pending guard on teardown", async () => {
  const read = host("off", new Promise(() => {}));
  await waitFor(() => expect(read.calls).toContain("scheduleStatus"));
  expect(read.guard.current).toBeNull();
  expect(read.button("Refresh").disabled).toBe(false);
  read.view.unmount();
  const write = host();
  fireEvent.click(await write.view.findByText(writeButtons.paused));
  expect(write.guard.current).toBeTypeOf("function");
  write.view.unmount();
  expect(write.guard.current).toBeNull();
  await act(async () => { write.writes[0](); });
  expect(write.guard.current).toBeNull();
});

it.each(["scene", "workspace"] as const)("isolates new %s from a late schedule receipt", async key => {
  const { view, button, scope, guard, writes, rerender } = host();
  fireEvent.click(await view.findByText(writeButtons.paused));
  scope[key] = key === "scene" ? "writing" : "workspace-b";
  rerender();
  await view.findByText(writeButtons.off);
  expect(guard.current).toBeNull();
  fireEvent.click(button(writeButtons.off));
  await act(async () => { writes[0](); });
  expect(await guard.current?.()).toBe(false);
  expect(button("Refresh").disabled).toBe(true);
  await act(async () => { writes[1](); });
  await view.findByText("Periodic sync is off.");
  expect(guard.current).toBeNull();
});

it("keeps a dirty form after a late discard answer and an unverified pause, then only rereads", async () => {
  let discard!: (ok: boolean) => void;
  vi.stubGlobal("confirm", () => new Promise<boolean>(resolve => { discard = resolve; }));
  const { view, button, guard, writes, calls } = host();
  await view.findByText(writeButtons.paused);
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: "draft" } });
  const leaving = guard.current!();
  fireEvent.click(button(writeButtons.paused));
  await act(async () => { writes[0](null); });
  expect(await view.findByText("Periodic sync status is unavailable.")).toBeTruthy();
  discard(true);
  expect(await leaving).toBe(false);
  expect(button("Refresh").disabled).toBe(false);
  fireEvent.click(button("Retry"));
  await view.findByText("Periodic sync is on.");
  expect(calls).toEqual(["status", "scheduleStatus", "setSchedule", "scheduleStatus"]);
  expect(view.getByDisplayValue("draft")).toBeTruthy();
});
