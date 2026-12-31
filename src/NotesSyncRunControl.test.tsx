import { fixture } from "./notes-sync-conflicts.fixture";
import { contract } from "./notes-sync-task.fixture";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { NotesSyncRunControl } from "./NotesSyncRunControl";
import { NotesSyncTab } from "./NotesSyncTab";
import { notesSyncMessage, notesSyncMessages, parseNotesSyncRunStatus } from "./notes-sync-task-state";

const connection = { endpoint: "https://fixture.invalid/dav/", username: "synthetic-user", vaultId: "synthetic-library" };
const idle = { runId: null, running: false, state: "idle", conflictCount: 0, retryAfterSeconds: null };
const running = { ...idle, runId: "run-one", running: true, state: "running" };
const base = { workspaceId: "workspace-one", revision: "saved-revision", connection, ready: true, getSceneId: () => "programming" };
type Args = { request: Record<string, unknown> };
const deferred = () => { let resolve!: (value: unknown) => void; const promise = new Promise(resolvePromise => { resolve = resolvePromise; }); return { promise, resolve }; };
beforeEach(() => { setLocale("en"); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("requires destination review and explicit confirmation; sends only saved revision and scope", async () => {
  const invoke = vi.fn(async (_command: string, args: Args) => args.request.kind === "start" ? running : idle);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  expect(invoke).toHaveBeenCalledOnce();
  expect(view.getByText(connection.endpoint)).toBeTruthy(); expect(view.getByText(connection.username)).toBeTruthy();
  expect(view.getByText(connection.vaultId)).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  await view.findByText(notesSyncMessages.running);
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_task", { request: { kind: "start", workspaceId: base.workspaceId, sceneId: "programming", revision: "saved-revision", confirmed: true } });
  expect(fetch).not.toHaveBeenCalled();
  view.unmount(); expect(invoke).toHaveBeenCalledTimes(2);
});

it("cancels the restored run by exact identity and does not cancel on settings unmount", async () => {
  const invoke = vi.fn(async (_command: string, args: Args) => args.request.kind === "cancel" ? { ...idle, runId: running.runId, state: "cancelled" } : running);
  const view = render(<NotesSyncRunControl {...base} ready={false} invoke={invoke} />);
  fireEvent.click(await view.findByRole("button", { name: "Cancel sync" }));
  await view.findByText(notesSyncMessages.cancelled);
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_task", { request: { kind: "cancel", workspaceId: base.workspaceId, sceneId: "programming", runId: "run-one" } });
  view.unmount(); expect(invoke).toHaveBeenCalledTimes(2);
});

it.each([
  { ...running, state: "synced" },
  { ...running, running: false },
  { ...running, runId: "  " },
  { ...idle, state: "synced" },
  { ...idle, state: "cancelled" },
])("rejects an inconsistent task status %j", value => {
  expect(() => parseNotesSyncRunStatus(value)).toThrow();
});

it.each(["previous run", "missing run", "contradictory state"] as const)(
  "checks status once instead of accepting a start receipt with a %s", async reason => {
    const previous = { ...idle, runId: "previous", state: "synced" };
    const receipt = reason === "previous run" ? previous : reason === "missing run"
      ? { ...previous, runId: null } : { ...running, state: "synced" };
    const invoke = vi.fn().mockResolvedValueOnce(previous).mockResolvedValueOnce(receipt).mockResolvedValueOnce(running);
    const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
    await view.findByText(notesSyncMessages.synced);
    fireEvent.click(view.getByText("Sync now"));
    await act(async () => { fireEvent.click(view.getByText("Confirm and sync")); });
    expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "start", "status"]);
    expect(view.getByText(notesSyncMessages.running)).toBeTruthy();
    expect(view.queryByText(notesSyncMessages.synced)).toBeNull();
    expect(view.queryByRole("alert")).toBeNull();
  },
);

it("does not report the previous success again when a lost start receipt cannot be reconciled", async () => {
  const previous = { ...idle, runId: "previous", state: "synced" };
  const invoke = vi.fn().mockResolvedValueOnce(previous).mockRejectedValueOnce(Error("lost"))
    .mockResolvedValueOnce(previous).mockResolvedValueOnce(running);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.synced);
  fireEvent.click(view.getByText("Sync now"));
  await act(async () => { fireEvent.click(view.getByText("Confirm and sync")); });
  expect(view.getByRole("alert")).toBeTruthy();
  expect(view.queryByText(notesSyncMessages.synced)).toBeNull();
  expect(view.getByText("Sync now").matches(":disabled")).toBe(true);
  fireEvent.click(view.getByText("Refresh sync status"));
  await view.findByText(notesSyncMessages.running);
  expect(view.queryByRole("alert")).toBeNull();
  expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "start", "status", "status"]);
});

it("does not treat another task's cancellation as a receipt for this task", async () => {
  const other = { ...idle, runId: "other", state: "cancelled" };
  const invoke = vi.fn().mockResolvedValueOnce(running).mockResolvedValueOnce(other).mockResolvedValueOnce(running);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  fireEvent.click(await view.findByText("Cancel sync"));
  await view.findByRole("alert");
  expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "cancel", "status"]);
  expect(view.getByText(notesSyncMessages.running)).toBeTruthy();
  expect(view.queryByText(notesSyncMessages.cancelled)).toBeNull();
  expect(view.getByRole("alert")).toBeTruthy();
});

it("requires a fresh status check if even the cancellation readback belongs to another task", async () => {
  const other = { ...idle, runId: "other", state: "cancelled" };
  const invoke = vi.fn().mockResolvedValueOnce(running).mockResolvedValueOnce(other)
    .mockResolvedValueOnce(other).mockResolvedValueOnce(idle);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  fireEvent.click(await view.findByText("Cancel sync"));
  await view.findByRole("alert");
  expect(view.queryByText(notesSyncMessages.cancelled)).toBeNull();
  expect(view.queryByText("Cancel sync")).toBeNull();
  expect(view.getByText("Sync now").matches(":disabled")).toBe(true);
  fireEvent.click(view.getByText("Refresh sync status"));
  await view.findByText(notesSyncMessages.idle);
  expect(view.getByText("Sync now").matches(":disabled")).toBe(false);
  expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "cancel", "status", "status"]);
});

it("shows a run that completed before cancellation instead of claiming it was cancelled", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(running)
    .mockResolvedValueOnce({ ...idle, runId: running.runId, state: "synced" });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  fireEvent.click(await view.findByText("Cancel sync"));
  await view.findByText(notesSyncMessages.synced);
  expect(view.queryByText(notesSyncMessages.cancelled)).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("ignores late reconciliation after switching workspaces and hides the previous result while checking", async () => {
  const pending = deferred();
  const previous = { ...idle, runId: "previous", state: "synced" };
  const invoke = vi.fn().mockResolvedValueOnce(previous).mockResolvedValueOnce(previous)
    .mockReturnValueOnce(pending.promise).mockResolvedValueOnce(idle);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.synced);
  fireEvent.click(view.getByText("Sync now"));
  await act(async () => { fireEvent.click(view.getByText("Confirm and sync")); });
  expect(view.queryByText(notesSyncMessages.synced)).toBeNull();
  expect(view.getByText("Sync now").matches(":disabled")).toBe(true);
  view.rerender(<NotesSyncRunControl {...base} workspaceId="workspace-two" invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  await act(async () => { pending.resolve(running); });
  expect(view.getByText(notesSyncMessages.idle)).toBeTruthy();
  expect(view.queryByText("Cancel sync")).toBeNull();
  expect(invoke.mock.calls.map(([, { request }]) => [request.workspaceId, request.kind])).toEqual([
    [base.workspaceId, "status"], [base.workspaceId, "start"], [base.workspaceId, "status"], ["workspace-two", "status"],
  ]);
});

it("reads the host after a lost start receipt without starting sync again", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(idle).mockRejectedValueOnce(Error("lost receipt")).mockResolvedValueOnce(running);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  await view.findByText(notesSyncMessages.running);
  expect(view.queryByRole("alert")).toBeNull();
  expect(invoke.mock.calls.map(([, { request }]) => request)).toEqual([
    { kind: "status", workspaceId: base.workspaceId, sceneId: "programming" },
    { kind: "start", workspaceId: base.workspaceId, sceneId: "programming", revision: base.revision, confirmed: true },
    { kind: "status", workspaceId: base.workspaceId, sceneId: "programming" },
  ]);
});

it("continues to observe the same run after a lost cancellation receipt", async () => {
  vi.useFakeTimers();
  const cancelled = { ...idle, runId: running.runId, state: "cancelled" };
  const invoke = vi.fn().mockResolvedValueOnce(running).mockRejectedValueOnce(Error("lost receipt"))
    .mockResolvedValueOnce(running).mockResolvedValueOnce(cancelled);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  fireEvent.click(view.getByRole("button", { name: "Cancel sync" }));
  await act(async () => {});
  expect(view.getByText(notesSyncMessages.running)).toBeTruthy();
  expect(view.getByRole("alert")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  expect(view.getByText(notesSyncMessages.cancelled)).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
  expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "cancel", "status", "status"]);
});

it("blocks mutation after both the action receipt and its status read fail", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(running).mockRejectedValueOnce(Error("lost receipt"))
    .mockRejectedValueOnce(Error("unavailable")).mockResolvedValueOnce(running);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  fireEvent.click(await view.findByRole("button", { name: "Cancel sync" }));
  await view.findByRole("alert");
  expect((view.getByRole("button", { name: "Cancel sync" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Refresh sync status" }));
  await view.findByText(notesSyncMessages.running);
  expect((view.getByRole("button", { name: "Cancel sync" }) as HTMLButtonElement).disabled).toBe(false);
  expect(invoke.mock.calls.map(([, { request }]) => request.kind)).toEqual(["status", "cancel", "status", "status"]);
});

it.each(["same workspace", "another workspace"] as const)(
  "reconciles a local conflict save after settings remount (%s)",
  async (destination) => {
    const { workspaceId, revision, runId } = fixture.requests.apply;
    const scope = { ...base, workspaceId, revision };
    const conflicted = { ...idle, runId, state: "conflicts", conflictCount: 1, conflictsAvailable: true };
    const pending = deferred();
    let saved = false;
    const invoke = vi.fn(async (command: string, { request }: Args) => {
      if (command === "notes_sync_conflicts" && request.kind === "list") return fixture.responses.list;
      if (command === "notes_sync_conflicts" && request.kind === "apply") return pending.promise;
      if (command !== "notes_sync_task" || request.kind !== "status") throw Error("Unexpected sync action");
      if (request.workspaceId !== workspaceId) return idle;
      return saved ? { ...idle, runId, state: "resolvedLocally" } : conflicted;
    });
    const view = render(<NotesSyncRunControl {...scope} invoke={invoke} />);
    fireEvent.click(await view.findByRole("button", { name: "Resolve sync conflicts" }));
    fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
    fireEvent.click(view.getByRole("button", { name: "Review choices" }));
    fireEvent.click(view.getByRole("button", { name: "Confirm and save locally" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("notes_sync_conflicts", { request: fixture.requests.apply }));
    view.unmount();

    const sameWorkspace = destination === "same workspace";
    const reopened = render(<NotesSyncRunControl {...scope} workspaceId={sameWorkspace ? workspaceId : "different-workspace"} invoke={invoke} />);
    if (sameWorkspace) await reopened.findByRole("button", { name: "Resolve sync conflicts" });
    else await reopened.findByText(notesSyncMessages.idle);
    const beforeReceipt = invoke.mock.calls.length;
    await act(async () => { saved = true; pending.resolve(fixture.responses.apply); });
    if (sameWorkspace) {
      await reopened.findByText(notesSyncMessages.resolvedLocally);
      expect(reopened.queryByRole("button", { name: "Resolve sync conflicts" })).toBeNull();
      expect(invoke).toHaveBeenCalledTimes(beforeReceipt + 1);
    } else {
      expect(reopened.getByText(notesSyncMessages.idle)).toBeTruthy();
      expect(invoke).toHaveBeenCalledTimes(beforeReceipt);
    }
    expect(invoke.mock.calls.filter(([, { request }]) => request.kind === "apply")).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("invalidates confirmation when saved revision, destination, readiness or current scene changes", async () => {
  let scene = "programming";
  const props = { ...base, getSceneId: () => scene, invoke: vi.fn(async (_command: string, _args: Args) => idle) };
  const view = render(<NotesSyncRunControl {...props} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  view.rerender(<NotesSyncRunControl {...props} connection={{ ...connection, endpoint: "https://changed.invalid/" }} />);
  expect(view.queryByRole("button", { name: "Confirm and sync" })).toBeNull();
  view.rerender(<NotesSyncRunControl {...props} revision="revision-two" />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  view.rerender(<NotesSyncRunControl {...props} revision="revision-two" ready={false} />);
  expect(view.queryByRole("button", { name: "Confirm and sync" })).toBeNull();
  view.rerender(<NotesSyncRunControl {...props} revision="revision-two" />);
  fireEvent.click(view.getByRole("button", { name: "Sync now" })); scene = "another-scene";
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  await waitFor(() => expect(props.invoke).toHaveBeenLastCalledWith("notes_sync_task", { request: { kind: "status", workspaceId: base.workspaceId, sceneId: "another-scene" } }));
  expect(props.invoke.mock.calls.every(call => call[1].request.kind === "status")).toBe(true);
});

it("polls one request at a time while running and stops after terminal state", async () => {
  vi.useFakeTimers(); const poll = deferred();
  const invoke = vi.fn().mockResolvedValueOnce(running).mockReturnValueOnce(poll.promise);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  expect(invoke).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(invoke).toHaveBeenCalledTimes(2);
  await act(async () => { poll.resolve({ ...idle, runId: "run-one", state: "synced" }); });
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(invoke).toHaveBeenCalledTimes(2); expect(view.getByText(notesSyncMessages.synced)).toBeTruthy();
});

it("a delayed running poll cannot overwrite a completed cancellation", async () => {
  vi.useFakeTimers(); const poll = deferred();
  const invoke = vi.fn().mockResolvedValueOnce(running).mockReturnValueOnce(poll.promise).mockResolvedValueOnce({ ...idle, runId: "run-one", state: "cancelled" });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {}); await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  fireEvent.click(view.getByRole("button", { name: "Cancel sync" })); await act(async () => {});
  await act(async () => { poll.resolve(running); });
  expect(view.getByText(notesSyncMessages.cancelled)).toBeTruthy();
  expect(view.queryByRole("button", { name: "Cancel sync" })).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); expect(invoke).toHaveBeenCalledTimes(3);
});

it("stops polling on read failure and recovers only by manual refresh without exposing raw errors", async () => {
  vi.useFakeTimers();
  const invoke = vi.fn().mockResolvedValueOnce(running).mockRejectedValueOnce(Error("do-not-render-secret")).mockResolvedValueOnce({ ...idle, state: "network" });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {}); await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  expect(view.getByRole("alert").textContent).toBe("Could not read sync status. Refresh sync status to try again.");
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); expect(invoke).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).not.toContain("do-not-render-secret");
  fireEvent.click(view.getByRole("button", { name: "Refresh sync status" })); await act(async () => {});
  expect(view.getByText(notesSyncMessages.network)).toBeTruthy(); expect(invoke).toHaveBeenCalledTimes(3);
});

it("ignores a previous scope's late status and blocks an unrendered workspace switch", async () => {
  const old = deferred(); let workspace = base.workspaceId;
  const invoke = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(idle);
  const props = { ...base, invoke, getWorkspaceId: () => workspace };
  const view = render(<NotesSyncRunControl {...props} />);
  workspace = "workspace-two"; view.rerender(<NotesSyncRunControl {...props} workspaceId={workspace} />);
  await view.findByText(notesSyncMessages.idle); await act(async () => { old.resolve(running); });
  expect(view.queryByRole("button", { name: "Cancel sync" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Sync now" })); workspace = "workspace-three";
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  expect(view.getByRole("alert").textContent).toContain("Workspace or scene changed"); expect(invoke).toHaveBeenCalledTimes(2);
});

it("blocks manual sync until the saved connection retry deadline, including settings reopen", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T00:00:00.250Z"));
  const invoke = vi.fn().mockResolvedValue({
    ...idle, runId: "limited", state: "rateLimited", retryAfterSeconds: 42,
    retryAtUnixSeconds: Math.floor(Date.now() / 1000) + 3, retryRevision: base.revision,
  });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  expect(view.getByText(/3 s\./)).toBeTruthy();
  const sync = () => view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement;
  expect(sync().disabled).toBe(true);
  fireEvent.click(sync());
  expect(view.queryByRole("button", { name: "Confirm and sync" })).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  const reopened = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  const retry = reopened.getByRole("button", { name: "Sync now" }) as HTMLButtonElement;
  expect(reopened.getByText(/1 s\./)).toBeTruthy();
  expect(retry.disabled).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(749); });
  expect(retry.disabled).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(reopened.getByText("The server wait has ended. You can sync again manually.")).toBeTruthy();
  expect(retry.disabled).toBe(false);
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("does not carry a previous WebDAV connection wait to a new saved revision", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T00:00:00Z"));
  const invoke = vi.fn().mockResolvedValue({
    ...idle, runId: "limited", state: "rateLimited", retryAfterSeconds: 42,
    retryAtUnixSeconds: Date.now() / 1000 + 42, retryRevision: base.revision,
  });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  expect(view.getByText(/42 s\./)).toBeTruthy();
  expect((view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
  const next = { ...connection, endpoint: "https://other-fixture.invalid/dav/" };
  view.rerender(<NotesSyncRunControl {...base} revision="changed-revision" connection={next} invoke={invoke} />);
  expect(view.queryByText(/42 s\./)).toBeNull();
  const retry = view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement;
  expect(retry.disabled).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(42000); });
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(retry);
  expect(view.getByText(next.endpoint)).toBeTruthy();
  expect(view.queryByText(connection.endpoint)).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("reads an older absolute deadline without associating it with a saved connection", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T00:00:00Z"));
  const legacy = { ...idle, runId: "limited", state: "rateLimited", retryAfterSeconds: 42,
    retryAtUnixSeconds: Date.now() / 1000 + 3 };
  expect(parseNotesSyncRunStatus(legacy)).toEqual(legacy);
  const invoke = vi.fn().mockResolvedValue(legacy);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await act(async () => {});
  expect(view.getByText(/3 s\./)).toBeTruthy();
  expect((view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(false);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each(["authentication", "network", "rateLimited", "settingsChanged", "localChanged", "conflicts", "remoteReset", "unsupportedServer", "invalidKey", "tooLarge"])("shows the actual %s result without claiming success", async state => {
  const invoke = vi.fn().mockResolvedValue({ ...idle, runId: "run-one", state, retryAfterSeconds: state === "rateLimited" ? 42 : null, conflictCount: state === "conflicts" ? 3 : 0 });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages[state]);
  expect(view.queryByText(notesSyncMessages.synced)).toBeNull(); expect(view.getByText("Last sync result")).toBeTruthy();
  if (state === "rateLimited") {
    expect(view.getByText(/42 seconds/)).toBeTruthy();
    expect((view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(false);
  }
  if (state === "conflicts") expect(view.getByText("Conflicting records: 3")).toBeTruthy();
});

it("localizes confirmation and network results", async () => {
  setLocale("zh-CN");
  const invoke = vi.fn().mockResolvedValue({ ...idle, state: "network" });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText("无法连接云端，已保存的笔记和待同步任务均已保留。");
  fireEvent.click(view.getByRole("button", { name: "立即同步" }));
  expect(view.getByRole("button", { name: "确认并同步" })).toBeTruthy();
});

it("wires the real settings component to task status and explicit start, disabling draft settings", async () => {
  const settings = { revision: "saved-revision", connection, credentialStorage: "system", passwordConfigured: true, keyConfigured: true, state: "configured", syncAvailable: true };
  const invoke = vi.fn(async (command: string, args: Args) => command === "notes_sync_settings" ? settings : args.request.kind === "start" ? { ...idle, state: "synced", runId: "run-one" } : idle);
  const view = render(<NotesSyncTab getWorkspaceId={() => base.workspaceId} getSceneId={base.getSceneId} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.change(view.getByLabelText("WebDAV address"), { target: { value: "https://unsaved.invalid/" } });
  expect((view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(view.getByLabelText("WebDAV address"), { target: { value: connection.endpoint } });
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  await view.findByText(notesSyncMessages.synced);
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_task", { request: { kind: "start", workspaceId: base.workspaceId, sceneId: "programming", revision: "saved-revision", confirmed: true } });
  expect(view.queryByText(/task is not connected yet|Sync has not started/)).toBeNull(); expect(fetch).not.toHaveBeenCalled();
});

it("rejects malformed Host results and safely handles unknown state names", async () => {
  for (const value of [null, {}, { ...idle, running: true }, { ...idle, conflictCount: -1 }, { ...idle, retryAfterSeconds: 0.5 }, { ...idle, retryAtUnixSeconds: -1 }, { ...idle, retryRevision: "" }, { ...idle, retryRevision: 42 }]) expect(() => parseNotesSyncRunStatus(value)).toThrow();
  expect(notesSyncMessage("toString")).toBe(notesSyncMessages.failed);
  const invoke = vi.fn().mockResolvedValue({ ...idle, running: true });
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByRole("alert"); expect((view.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
});


it("does not fall back to a stale workspace when the current workspace disappears", async () => {
  let workspace: string | undefined = base.workspaceId;
  const invoke = vi.fn(async (_command: string, _args: Args) => idle);
  const view = render(<NotesSyncRunControl {...base} getWorkspaceId={() => workspace} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" })); workspace = undefined;
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  await view.findByRole("alert"); expect(invoke).toHaveBeenCalledOnce();
});

it("emits the shared production Rust request contract and reads its exact response shapes", async () => {
  const { requests, responses } = contract;
  expect(contract.schemaVersion).toBe(1);
  for (const response of Object.values(responses)) expect(parseNotesSyncRunStatus(response)).toEqual(response);
  const invoke = vi.fn(async (_command: string, args: Args) => responses[args.request.kind === "status" ? "idle" : args.request.kind === "start" ? "running" : "cancelled"]);
  const view = render(<NotesSyncRunControl {...base} workspaceId={requests.status.workspaceId} revision={requests.start.revision} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByRole("button", { name: "Sync now" }));
  fireEvent.click(view.getByRole("button", { name: "Confirm and sync" }));
  fireEvent.click(await view.findByRole("button", { name: "Cancel sync" }));
  await view.findByText(notesSyncMessages.cancelled);
  expect(invoke.mock.calls).toEqual((["status", "start", "cancel"] as const).map(kind => ["notes_sync_task", { request: requests[kind] }]));
});

const conflictRun = { ...idle, state: "conflicts", runId: fixture.requests.list.runId, conflictCount: 1, conflictsAvailable: true };

async function openReview(read: () => Promise<unknown>) {
  const { workspaceId, sceneId, revision } = fixture.requests.list;
  const invoke = vi.fn(async (command: string, { request }: Args) => {
    if (command === "notes_sync_task" && request.kind === "status") return read();
    if (command === "notes_sync_conflicts" && request.kind === "list") return fixture.responses.list;
    throw Error("unexpected request");
  });
  const panel = (version = revision) => <NotesSyncRunControl {...base} workspaceId={workspaceId} revision={version}
    getWorkspaceId={() => workspaceId} getSceneId={() => sceneId} invoke={invoke} />;
  const view = render(panel());
  fireEvent.click(await view.findByRole("button", { name: "Resolve sync conflicts" }));
  const picker = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: "both" } });
  return { view, invoke, picker, panel };
}

it.each([
  { revision: "other" },
  { connection: { ...connection, endpoint: "https://other.invalid/" } },
  { connection: { ...connection, username: "other" } },
  { connection: { ...connection, vaultId: "other" } },
])("does not revive an old sync confirmation when %j changes and returns", async changed => {
  const invoke = vi.fn().mockResolvedValue(idle);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByText("Sync now"));
  expect(view.getByText("Confirm and sync")).toBeTruthy();
  view.rerender(<NotesSyncRunControl {...base} {...changed} invoke={invoke} />);
  view.rerender(<NotesSyncRunControl {...base} invoke={invoke} />);
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each(["another run", "read failure"])("retires the sync confirmation across a status refresh with %s", async reason => {
  const invoke = vi.fn().mockResolvedValueOnce(idle);
  if (reason === "another run") invoke.mockResolvedValueOnce(conflictRun);
  else invoke.mockRejectedValueOnce(Error("offline"));
  invoke.mockResolvedValue(idle);
  const view = render(<NotesSyncRunControl {...base} invoke={invoke} />);
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByText("Sync now"));
  const refresh = view.getByText("Refresh sync status");
  await act(async () => { fireEvent.click(refresh); });
  expect(view.queryByText("Confirm and sync")).toBeNull();
  await act(async () => { fireEvent.click(refresh); });
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "status", "status"]);
});

it("retires the sync confirmation on opening conflict review and requires a fresh one on close", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(conflictRun).mockResolvedValueOnce(fixture.responses.list)
    .mockResolvedValueOnce(running);
  const view = render(<NotesSyncRunControl {...base} revision={fixture.requests.list.revision} invoke={invoke} />);
  const resolve = await view.findByText("Resolve sync conflicts");
  fireEvent.click(view.getByText("Sync now"));
  expect(view.getByText("Confirm and sync")).toBeTruthy();
  fireEvent.click(resolve);
  await view.findByRole("combobox");
  expect(view.getByText("Sync now").matches(":disabled")).toBe(true);
  expect(view.getByText("Refresh sync status").matches(":disabled")).toBe(false);
  expect(view.queryByText("Confirm and sync")).toBeNull();
  fireEvent.click(view.getByText("Close conflict review"));
  expect(view.queryByText("Confirm and sync")).toBeNull();
  fireEvent.click(view.getByText("Sync now"));
  fireEvent.click(view.getByText("Confirm and sync"));
  await view.findByText(notesSyncMessages.running);
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "start"]);
});

it("protects the open conflict review from a second manual sync during a local write", async () => {
  const pending = deferred();
  const invoke = vi.fn().mockResolvedValueOnce(conflictRun).mockResolvedValueOnce(fixture.responses.list)
    .mockReturnValueOnce(pending.promise).mockResolvedValue({ ...idle, runId: conflictRun.runId, state: "resolvedLocally" });
  const view = render(<NotesSyncRunControl {...base} revision={fixture.requests.list.revision} invoke={invoke} />);
  fireEvent.click(await view.findByText("Resolve sync conflicts"));
  const picker = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: "both" } });
  fireEvent.click(view.getByText("Review choices"));
  fireEvent.click(view.getByText("Confirm and save locally"));
  await view.findByText("Saving conflict choices…");
  const sync = view.getByText("Sync now") as HTMLButtonElement;
  fireEvent.click(sync);
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(sync.disabled).toBe(true);
  expect(picker.value).toBe("both");
  await act(async () => { pending.resolve(fixture.responses.apply); });
  await view.findByText(notesSyncMessages.resolvedLocally);
  expect(sync.disabled).toBe(false);
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "apply", "status"]);
});

it("keeps confirmation on an equivalent rerender but drops it on a host status refresh", async () => {
  const invoke = vi.fn().mockResolvedValue(idle);
  const panel = () => <NotesSyncRunControl {...base} connection={{ ...connection }} invoke={invoke} />;
  const view = render(panel());
  await view.findByText(notesSyncMessages.idle);
  fireEvent.click(view.getByText("Sync now"));
  view.rerender(panel());
  expect(view.getByText("Confirm and sync")).toBeTruthy();
  await act(async () => {
    window.dispatchEvent(new CustomEvent("notes-sync-running", {
      detail: { workspaceId: base.workspaceId, sceneId: "programming" },
    }));
  });
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "status"]);
});

it("keeps sync paused after a lost local receipt until the review closes", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(conflictRun).mockResolvedValueOnce(fixture.responses.list)
    .mockRejectedValueOnce(Error("lost receipt")).mockResolvedValue(conflictRun);
  const view = render(<NotesSyncRunControl {...base} revision={fixture.requests.list.revision} invoke={invoke} />);
  fireEvent.click(await view.findByText("Resolve sync conflicts"));
  const picker = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: "local" } });
  fireEvent.click(view.getByText("Review choices"));
  fireEvent.click(view.getByText("Confirm and save locally"));
  await view.findByText(/local save result could not be confirmed/);
  expect(picker.value).toBe("local");
  expect(view.getByText("Sync now").matches(":disabled")).toBe(true);
  expect(view.getByText("Close the review to sync.")).toBeTruthy();
  fireEvent.click(view.getByText("Close conflict review"));
  expect(view.getByText("Sync now").matches(":disabled")).toBe(false);
  expect(view.queryByText("Confirm and sync")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "apply", "status"]);
});

it("does not confirm a partial review when the task reports more conflicts than the list", async () => {
  const { view, invoke, picker } = await openReview(async () => ({ ...conflictRun, conflictCount: 2 }));
  expect(picker.matches(":disabled")).toBe(true);
  expect(view.getByRole("alert")).toBeTruthy();
  expect(view.getByText("Review choices").matches(":disabled")).toBe(true);
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list"]);
});

it("locks a changed conflict count until it matches again and requires another review", async () => {
  const read = vi.fn().mockResolvedValueOnce(conflictRun).mockResolvedValueOnce({ ...conflictRun, conflictCount: 2 })
    .mockResolvedValueOnce(conflictRun);
  const { view, invoke, picker } = await openReview(read);
  fireEvent.click(view.getByText("Review choices"));
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  const refresh = view.getByText("Refresh sync status");
  await act(async () => { fireEvent.click(refresh); });
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  expect(picker.matches(":disabled")).toBe(true);
  expect(picker.value).toBe("both");
  expect(view.getByRole("alert")).toBeTruthy();
  await act(async () => { fireEvent.click(refresh); });
  expect(picker.matches(":disabled")).toBe(false);
  expect(picker.value).toBe("both");
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  fireEvent.click(view.getByText("Review choices"));
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "status", "status"]);
});

it("locks stale choices after status failure until the same run is verified and reviewed again", async () => {
  const read = vi.fn().mockResolvedValueOnce(conflictRun).mockRejectedValueOnce(Error("private-error")).mockResolvedValue(conflictRun);
  const { view, invoke, picker } = await openReview(read);
  const refresh = view.getByText("Refresh sync status");
  const review = view.getByText("Review choices") as HTMLButtonElement;
  fireEvent.click(review);
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  fireEvent.click(refresh);
  await view.findByText("Sync status is unavailable.");
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  expect(review.disabled).toBe(true);
  expect(picker.matches(":disabled")).toBe(true);
  expect((view.getByRole("button", { name: "Resolve sync conflicts" }) as HTMLButtonElement).disabled).toBe(true);
  expect(view.queryByText(/Save or discard unsaved|private-error/)).toBeNull();
  fireEvent.click(review);
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  fireEvent.click(refresh);
  await waitFor(() => expect(review.disabled).toBe(false));
  expect(view.getByRole("combobox")).toBe(picker);
  expect(picker.value).toBe("both");
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  fireEvent.click(review);
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "status", "status"]);
});

it("keeps conflict choices when a host recreates scope getters for the same target", async () => {
  const { view, panel, picker, invoke } = await openReview(async () => conflictRun);
  await act(async () => view.rerender(panel()));
  expect(view.queryByRole("combobox")).toBe(picker);
  expect(picker.value).toBe("both");
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("discards the review after a settings change even when the former revision returns", async () => {
  const { view, panel, invoke } = await openReview(async () => conflictRun);
  view.rerender(panel("new-revision"));
  expect(view.queryByRole("combobox")).toBeNull();
  view.rerender(panel());
  expect(view.queryByRole("combobox")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list"]);
});

it("does not transfer the open review or load another run without an explicit request", async () => {
  const read = vi.fn().mockResolvedValueOnce(conflictRun).mockResolvedValue({ ...conflictRun, runId: "other" });
  const { view, invoke } = await openReview(read);
  await act(async () => { fireEvent.click(view.getByText("Refresh sync status")); });
  expect(view.queryByText("Review choices")).toBeNull();
  expect(view.queryByRole("combobox")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "list", "status"]);
});
