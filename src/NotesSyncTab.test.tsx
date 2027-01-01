import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { NotesSyncTab } from "./NotesSyncTab";

const recoveryCode = `ZNS1-${"A".repeat(43)}`;
const connection = { endpoint: "https://fixture.invalid/dav/", username: "synthetic", vaultId: "a36d8128-2a5b-4e44-a242-e2f093610eda" };
const empty = { revision: null, connection: { ...connection, endpoint: "", username: "" }, credentialStorage: "system", passwordConfigured: false, keyConfigured: false, state: "unconfigured", syncAvailable: false };
const configured = { ...empty, revision: "revision-a", connection, passwordConfigured: true, keyConfigured: true, state: "configured" };
const workspace = () => "workspace-a";
beforeEach(() => { setLocale("en"); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("saves explicit configuration and credentials without note, network or localStorage writes", async () => {
  const storageWrite = vi.spyOn(Storage.prototype, "setItem");
  const invoke = vi.fn(async (_command, args) => args.request.kind === "status" ? empty : configured);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("WebDAV address"), { target: { value: connection.endpoint } });
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: connection.username } });
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "synthetic-password" } });
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  expect(view.queryByText("Cloud sync settings have unsaved changes.")).not.toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Save cloud sync settings" }));
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect(view.queryByText("Cloud sync settings have unsaved changes.")).toBeNull();
  expect(invoke.mock.calls).toEqual([
    ["notes_sync_settings", { request: { kind: "status", workspaceId: "workspace-a" } }],
    ["notes_sync_settings", { request: { kind: "save", workspaceId: "workspace-a", settings: { expectedRevision: null, connection, password: "synthetic-password", recoveryCode } } }],
  ]);
  expect((view.getByLabelText("Cloud password") as HTMLInputElement).value).toBe("");
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).value).toBe("");
  expect(storageWrite).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
});

it.each([
  { reason: "missing key", receipt: { state: "credentialsMissing", keyConfigured: false }, password: "", code: recoveryCode },
  { reason: "missing password", receipt: { state: "credentialsMissing", passwordConfigured: false }, password: "sample-password", code: "" },
  { reason: "unknown flags", receipt: { state: "credentialsMissing", passwordConfigured: undefined, keyConfigured: undefined }, password: "sample-password", code: recoveryCode },
  { reason: "storage unavailable", receipt: { state: "credentialsUnavailable" }, password: "sample-password", code: recoveryCode },
])("preserves unconfirmed credentials after a partial save ($reason) and retries only on request", async ({ receipt, password, code }) => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  const leaveGuard = { current: null as null | (() => Promise<boolean>) };
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce({ recoveryCode })
    .mockResolvedValueOnce({ ...configured, ...receipt }).mockResolvedValueOnce({ ...configured, revision: "revision-b" });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} leaveGuard={leaveGuard} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("WebDAV address"), { target: { value: connection.endpoint } });
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: connection.username } });
  const cloud = view.getByLabelText("Cloud password") as HTMLInputElement;
  const recovery = view.getByLabelText("Recovery code") as HTMLInputElement;
  fireEvent.change(cloud, { target: { value: "sample-password" } });
  fireEvent.click(view.getByText("Create recovery code"));
  await view.findByDisplayValue(recoveryCode);
  fireEvent.click(view.getByLabelText("Show recovery code"));
  const save = view.getByText("Save cloud sync settings");
  await act(async () => { fireEvent.click(save); });
  expect([cloud.value, recovery.value]).toEqual([password, code]);
  expect(recovery.type).toBe("password");
  expect(view.queryByText(/credentials are saved/)).toBeNull();
  expect(view.getByText("Cloud sync settings have unsaved changes.")).toBeTruthy();
  expect(await leaveGuard.current!()).toBe(false);
  await act(async () => { fireEvent.click(view.getByText("Refresh")); });
  expect(confirm).toHaveBeenCalledTimes(2);
  expect([cloud.value, recovery.value]).toEqual([password, code]);
  expect(invoke).toHaveBeenCalledTimes(3);
  fireEvent.click(save);
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect(invoke.mock.calls[3][1].request.settings).toEqual({
    expectedRevision: configured.revision, connection, password: password || null, recoveryCode: code || null,
  });
  expect([cloud.value, recovery.value]).toEqual(["", ""]);
  expect(leaveGuard.current).toBeNull();
});

it("keeps a partial credential draft only in its workspace and never displays host-supplied secrets", async () => {
  setLocale("zh-CN");
  const invoke = vi.fn().mockResolvedValueOnce({ ...empty, connection })
    .mockResolvedValueOnce({ ...configured, state: "credentialsMissing", keyConfigured: false,
      password: "host-password", recoveryCode: "host-code" })
    .mockResolvedValueOnce(empty);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByDisplayValue(connection.endpoint);
  fireEvent.change(view.getByLabelText("恢复码"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByText("保存同步配置"));
  await view.findByText("缺少恢复密钥。");
  expect(view.getByText("云端密码已保管。")).toBeTruthy();
  expect(view.queryByDisplayValue(/host-/)).toBeNull();
  expect(view.getByDisplayValue(recoveryCode)).toBeTruthy();
  view.rerender(<NotesSyncTab getWorkspaceId={() => "workspace-b"} invoke={invoke} />);
  await view.findByText("尚未配置笔记云同步。");
  expect(view.queryByDisplayValue(recoveryCode)).toBeNull();
  expect(view.queryByText("同步配置有尚未保存的修改。")).toBeNull();
});

it("accepts a fully configured legacy receipt without partial credential flags", async () => {
  const invoke = vi.fn().mockResolvedValueOnce({ ...empty, connection })
    .mockResolvedValueOnce({ ...configured, passwordConfigured: undefined, keyConfigured: undefined });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByDisplayValue(connection.endpoint);
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByText("Save cloud sync settings"));
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect(view.queryByDisplayValue(recoveryCode)).toBeNull();
  expect(view.queryByRole("alert")).toBeNull();
});

it("generates only on explicit request and keeps a new recovery code masked until revealed", async () => {
  const invoke = vi.fn(async (_command, args) => args.request.kind === "status" ? empty : { recoveryCode });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured."); expect(invoke).toHaveBeenCalledOnce();
  fireEvent.click(view.getByRole("button", { name: "Create recovery code" }));
  const input = view.getByLabelText("Recovery code") as HTMLInputElement;
  await waitFor(() => expect(input.value).toBe(recoveryCode));
  expect(input.type).toBe("password");
  fireEvent.click(view.getByLabelText("Show recovery code")); expect(input.type).toBe("text");
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_settings", { request: { kind: "newRecoveryCode", workspaceId: "workspace-a" } });
  expect(fetch).not.toHaveBeenCalled();
});

it("masks a newly generated code even if the empty field was visible", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce({ recoveryCode });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const reveal = view.getByLabelText("Show recovery code") as HTMLInputElement;
  fireEvent.click(reveal);
  fireEvent.click(view.getByText("Create recovery code"));
  const input = await view.findByDisplayValue(recoveryCode) as HTMLInputElement;
  expect(input.type).toBe("password");
  expect(reveal.checked).toBe(false);
});

it("requires confirmation before replacing input and lets the user cancel without calling the host", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce({ recoveryCode });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const input = view.getByLabelText("Recovery code") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "sample-input" } });
  fireEvent.click(view.getByLabelText("Show recovery code"));
  fireEvent.click(view.getByText("Create recovery code"));
  expect(invoke).toHaveBeenCalledOnce();
  fireEvent.click(view.getByText("Cancel"));
  expect(input.value).toBe("sample-input");
  expect(input.type).toBe("text");
  expect(view.queryByText("Confirm replacement")).toBeNull();
  fireEvent.click(view.getByText("Create recovery code"));
  fireEvent.click(view.getByText("Confirm replacement"));
  await waitFor(() => expect(input.value).toBe(recoveryCode));
  expect(input.type).toBe("password");
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_settings", {
    request: { kind: "newRecoveryCode", workspaceId: "workspace-a" },
  });
  expect(fetch).not.toHaveBeenCalled();
});

it("protects an unsaved generated code from another click and invalidates confirmation on edits", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockResolvedValue({ recoveryCode });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.click(view.getByText("Create recovery code"));
  const input = await view.findByDisplayValue(recoveryCode);
  fireEvent.click(view.getByText("Create recovery code"));
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(view.getByText("Confirm replacement")).toBeTruthy();
  fireEvent.change(input, { target: { value: "different-input" } });
  expect(view.queryByText("Confirm replacement")).toBeNull();
  fireEvent.click(view.getByText("Create recovery code"));
  expect(view.getByText("Confirm replacement")).toBeTruthy();
  fireEvent.change(view.getByLabelText("WebDAV address"), { target: { value: connection.endpoint } });
  expect(view.queryByText("Confirm replacement")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("keeps the original on generation failure and requires another confirmation to retry", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockRejectedValueOnce(Error("host failure"))
    .mockResolvedValueOnce({ recoveryCode });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const input = view.getByLabelText("Recovery code") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "sample-input" } });
  fireEvent.click(view.getByLabelText("Show recovery code"));
  fireEvent.click(view.getByText("Create recovery code"));
  fireEvent.submit(view.container.querySelector("form")!);
  expect(invoke).toHaveBeenCalledOnce();
  expect(view.getByRole("alert").textContent).not.toContain(input.value);
  fireEvent.click(view.getByText("Confirm replacement"));
  await view.findByText("Could not read or save cloud sync settings.");
  expect(input.value).toBe("sample-input");
  expect(input.type).toBe("text");
  fireEvent.click(view.getByText("Create recovery code"));
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.click(view.getByText("Confirm replacement"));
  await waitFor(() => expect(input.value).toBe(recoveryCode));
  expect(input.type).toBe("password");
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "newRecoveryCode", "newRecoveryCode"]);
});

it("drops the pending replacement when a workspace changes before confirmation", async () => {
  let id = "workspace-a";
  const getWorkspaceId = () => id;
  const invoke = vi.fn().mockResolvedValue(empty);
  const view = render(<NotesSyncTab getWorkspaceId={getWorkspaceId} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const input = view.getByLabelText("Recovery code") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "sample-input" } });
  fireEvent.click(view.getByText("Create recovery code"));
  id = "workspace-b";
  fireEvent.click(view.getByText("Confirm replacement"));
  await view.findByText("Cloud sync is not configured.");
  expect(input.value).toBe("");
  expect(view.queryByText("Confirm replacement")).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request)).toEqual([
    { kind: "status", workspaceId: "workspace-a" },
    { kind: "status", workspaceId: "workspace-b" },
  ]);
});

it("keeps the draft and reveal state on cancel, then reloads only after confirmation", async () => {
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const invoke = vi.fn(async (_command, args) => args.request.kind === "newRecoveryCode" ? { recoveryCode } : empty);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const endpoint = view.getByLabelText("WebDAV address") as HTMLInputElement;
  const password = view.getByLabelText("Cloud password") as HTMLInputElement;
  const recovery = view.getByLabelText("Recovery code") as HTMLInputElement;
  const refresh = view.getByRole("button", { name: "Refresh" });
  fireEvent.change(endpoint, { target: { value: connection.endpoint } });
  fireEvent.change(password, { target: { value: "synthetic-password" } });
  fireEvent.click(view.getByRole("button", { name: "Create recovery code" }));
  await waitFor(() => expect(recovery.value).toBe(recoveryCode));
  fireEvent.click(view.getByLabelText("Show recovery code"));

  await act(async () => { fireEvent.click(refresh); });
  expect(confirm).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(endpoint.value).toBe(connection.endpoint);
  expect(password.value).toBe("synthetic-password");
  expect(recovery.value).toBe(recoveryCode);
  expect(recovery.type).toBe("text");

  await act(async () => { fireEvent.click(refresh); });
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_settings", { request: { kind: "status", workspaceId: "workspace-a" } });
  expect(endpoint.value).toBe("");
  expect(password.value).toBe("");
  expect(recovery.value).toBe("");
  expect(recovery.type).toBe("password");
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects duplicate and stale leave requests, including refresh while confirming", async () => {
  let finish!: (discard: boolean) => void;
  const confirm = vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(Error("fixture failure")).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const leaveGuard = { current: null as null | (() => Promise<boolean>) };
  const invoke = vi.fn().mockResolvedValue(empty);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} leaveGuard={leaveGuard} />);
  await view.findByText("Cloud sync is not configured.");
  const user = view.getByLabelText("WebDAV username") as HTMLInputElement;
  fireEvent.change(user, { target: { value: "first" } });
  const pending = leaveGuard.current!();
  expect(await leaveGuard.current!()).toBe(false);
  fireEvent.click(view.getByText("Refresh"));
  expect(confirm).toHaveBeenCalledOnce();
  fireEvent.change(user, { target: { value: "second" } });
  finish(true);
  expect(await pending).toBe(false);
  await act(async () => { expect(await leaveGuard.current!()).toBe(false); });
  expect(view.getByText("Could not confirm leaving. Your unsaved settings are kept.")).toBeTruthy();
  expect(user.value).toBe("second");
  expect(await leaveGuard.current!()).toBe(true);
  expect(invoke).toHaveBeenCalledOnce();
  view.unmount();
  expect(leaveGuard.current).toBeNull();
});

it("allows leaving during initial read, blocks during save and releases after a verified save", async () => {
  let read!: (value: typeof configured) => void, save!: (value: typeof configured) => void;
  const invoke = vi.fn().mockImplementationOnce(() => new Promise(resolve => { read = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { save = resolve; }));
  const confirm = vi.fn();
  vi.stubGlobal("confirm", confirm);
  const leaveGuard = { current: null as null | (() => Promise<boolean>) };
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} leaveGuard={leaveGuard} />);
  expect(leaveGuard.current).toBeNull();
  await act(async () => { read(configured); });
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "fixture" } });
  fireEvent.click(view.getByText("Save cloud sync settings"));
  expect(await leaveGuard.current!()).toBe(false);
  await act(async () => { save({ ...configured, revision: "revision-b" }); });
  expect(leaveGuard.current).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
});

it("keeps the draft but hides the code and disarms replacement on scene change", async () => {
  const invoke = vi.fn().mockResolvedValue(empty);
  const panel = (scene: string) => <NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />;
  const view = render(panel("programming"));
  await view.findByText("Cloud sync is not configured.");
  const code = view.getByLabelText("Recovery code") as HTMLInputElement;
  fireEvent.change(code, { target: { value: recoveryCode } });
  fireEvent.click(view.getByLabelText("Show recovery code"));
  fireEvent.click(view.getByText("Create recovery code"));
  expect(view.getByText("Confirm replacement")).toBeTruthy();
  view.rerender(panel("programming"));
  expect(code.type).toBe("text");
  expect(view.getByText("Confirm replacement")).toBeTruthy();
  view.rerender(panel("writing"));
  expect(code.value).toBe(recoveryCode);
  expect(code.type).toBe("password");
  expect(view.queryByText("Confirm replacement")).toBeNull();
  expect((view.getByLabelText("Show recovery code") as HTMLInputElement).checked).toBe(false);
  fireEvent.click(view.getByText("Create recovery code"));
  expect(view.getByText("Confirm replacement")).toBeTruthy();
  expect(invoke).toHaveBeenCalledOnce();
});

it("ignores a late discard confirmation even after switching back to the original scene", async () => {
  let finish!: (value: boolean) => void;
  vi.stubGlobal("confirm", () => new Promise<boolean>(resolve => { finish = resolve; }));
  const invoke = vi.fn().mockResolvedValue(empty);
  const panel = (scene: string) => <NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />;
  const view = render(panel("programming"));
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft-password" } });
  fireEvent.click(view.getByText("Refresh"));
  view.rerender(panel("writing"));
  view.rerender(panel("programming"));
  await act(async () => { finish(true); });
  expect(invoke).toHaveBeenCalledOnce();
  expect(view.getByDisplayValue("draft-password")).toBeTruthy();
});

it("ignores a pending refresh confirmation after loading another workspace", async () => {
  let finishConfirmation!: (confirmed: boolean) => void;
  const confirm = vi.fn(() => new Promise<boolean>(resolve => { finishConfirmation = resolve; }));
  vi.stubGlobal("confirm", confirm);
  const otherWorkspace = () => "workspace-b";
  const invoke = vi.fn(async (_command, args) => args.request.workspaceId === "workspace-a"
    ? empty : { ...configured, connection: { ...connection, username: "workspace-b" } });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });

  const refresh = view.getByRole("button", { name: "Refresh" });
  fireEvent.click(refresh);
  fireEvent.click(refresh);
  expect(confirm).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledOnce();

  view.rerender(<NotesSyncTab getWorkspaceId={otherWorkspace} invoke={invoke} />);
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  await act(async () => { finishConfirmation(true); });
  expect(invoke.mock.calls.map(([, args]) => args.request.workspaceId)).toEqual(["workspace-a", "workspace-b"]);
  expect((view.getByLabelText("WebDAV username") as HTMLInputElement).value).toBe("workspace-b");
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).value).toBe("");
  expect(fetch).not.toHaveBeenCalled();
});

it("reloads the current workspace when it changes while refresh is reading status", async () => {
  let workspaceId = "workspace-a";
  let finishRefresh!: (value: unknown) => void;
  const getWorkspaceId = () => workspaceId;
  const confirm = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("confirm", confirm);
  const invoke = vi.fn()
    .mockResolvedValueOnce(empty)
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve; }))
    .mockResolvedValueOnce({ ...configured, connection: { ...connection, username: "workspace-b" } });
  const view = render(<NotesSyncTab getWorkspaceId={getWorkspaceId} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(finishRefresh).toBeTypeOf("function"));

  workspaceId = "workspace-b";
  await act(async () => { finishRefresh({ ...configured, connection: { ...connection, username: "old-workspace" } }); });
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect((view.getByLabelText("WebDAV username") as HTMLInputElement).value).toBe("workspace-b");
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).value).toBe("");
  expect(invoke.mock.calls.map(([, args]) => args.request.workspaceId)).toEqual(["workspace-a", "workspace-a", "workspace-b"]);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps stored secrets absent from the form and sends blank values as preserve intent", async () => {
  const invoke = vi.fn(async (_command: string, _args: unknown) => configured);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect((view.getByLabelText("Cloud password") as HTMLInputElement).value).toBe("");
  expect((view.getByRole("button", { name: "Create recovery code" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Save cloud sync settings" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(invoke.mock.calls[1][1]).toEqual({ request: { kind: "save", workspaceId: "workspace-a", settings: { expectedRevision: "revision-a", connection, password: null, recoveryCode: null } } });
});

it("reports disabled system credentials and cannot save or generate even with a synthetic submit", async () => {
  const invoke = vi.fn(async () => ({ ...empty, credentialStorage: "disabled", state: "credentialStorageDisabled" }));
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("System credentials are disabled in this isolated profile.");
  expect(view.getByRole("region", { name: "Notes cloud sync" })).toBeTruthy();
  expect(view.getByRole("heading", { name: "Notes cloud sync" })).toBeTruthy();
  expect(view.getByText("Sync settings are read-only here. You can still edit notes locally.")).toBeTruthy();
  expect(view.queryByText(/not connected yet|Use Sync now/)).toBeNull();
  expect(view.container.querySelector("fieldset")?.disabled).toBe(true);
  fireEvent.submit(view.container.querySelector("form") as HTMLFormElement);
  fireEvent.click(view.getByRole("button", { name: "Create recovery code" }));
  expect(invoke).toHaveBeenCalledOnce();
});

it("waits for the host status before explaining sync and restores the isolated notice on refresh", async () => {
  let resolve!: (value: unknown) => void;
  const first = new Promise(done => { resolve = done; });
  const invoke = vi.fn(async (command: string): Promise<unknown> => command === "notes_sync_task"
    ? { runId: null, state: "idle", running: false, conflictCount: 0, retryAfterSeconds: null }
    : { ...empty, credentialStorage: "disabled", state: "credentialStorageDisabled" }
  ).mockReturnValueOnce(first);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  expect(view.queryByText(/not connected yet|Use Sync now|read-only here/)).toBeNull();
  await act(async () => { resolve({ ...empty, syncAvailable: true }); });
  await view.findByText(/Use Sync now/);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await view.findByText(/read-only here/);
  expect(view.queryByText(/not connected yet|Use Sync now/)).toBeNull();
  expect(view.container.querySelector("fieldset")?.disabled).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});

it("shows actual unavailable or incomplete readiness without inventing runtime sync states", async () => {
  const invoke = vi.fn().mockResolvedValueOnce({ ...configured, state: "credentialsUnavailable" }).mockResolvedValueOnce({ ...empty, connection, state: "credentialsMissing" });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("System credential storage is unavailable. Your saved configuration is kept.");
  expect(view.queryByText(/Cloud password is missing/)).toBeNull();
  expect(view.queryByText(/Recovery key is missing/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await view.findByText("Configuration saved. Add the cloud password and recovery code to complete setup.");
  expect(view.queryByRole("button", { name: /sync now|pause/i })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("discards the old workspace's late save response and clears secret inputs before refreshing the new scope", async () => {
  let workspaceId = "workspace-a", finish!: (value: unknown) => void;
  const getWorkspaceId = () => workspaceId;
  const invoke = vi.fn(async (_command, args) => {
    if (args.request.kind === "save") return new Promise(resolve => { finish = resolve; });
    return args.request.workspaceId === "workspace-a" ? configured : { ...empty, connection: { ...connection, username: "workspace-b" } };
  });
  const view = render(<NotesSyncTab getWorkspaceId={getWorkspaceId} invoke={invoke} />);
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "pending-secret" } });
  fireEvent.click(view.getByRole("button", { name: "Save cloud sync settings" }));
  await waitFor(() => expect(finish).toBeTypeOf("function")); workspaceId = "workspace-b";
  await act(async () => { finish(configured); });
  await waitFor(() => expect((view.getByLabelText("WebDAV username") as HTMLInputElement).value).toBe("workspace-b"));
  expect((view.getByLabelText("Cloud password") as HTMLInputElement).value).toBe("");
  expect(invoke).toHaveBeenLastCalledWith("notes_sync_settings", { request: { kind: "status", workspaceId: "workspace-b" } });
});

it("uses safe localized errors instead of echoing backend text or typed secrets", async () => {
  setLocale("zh-CN");
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockRejectedValueOnce(Error("synthetic-secret-must-not-render"));
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("尚未配置笔记云同步。");
  fireEvent.click(view.getByRole("button", { name: "保存同步配置" }));
  expect((await view.findByRole("alert")).textContent).toBe("无法读取或保存笔记云同步设置。");
  expect(document.body.textContent).not.toContain("synthetic-secret-must-not-render");
});

it("does not call an unreadable saved configuration unconfigured", async () => {
  const invoke = vi.fn().mockRejectedValue("notes_sync_settings_invalid");
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync settings could not be read safely. The saved files are kept.");
  expect(view.getByRole("status").textContent).toBe("Cloud sync status is unavailable.");
  expect(view.queryByText("Cloud sync is not configured.")).toBeNull();
});

it("requires confirmation and binds pause and off to the latest grant", async () => {
  const changes: Record<string, unknown>[] = [];
  const invoke = vi.fn(async (command, { request }) => {
    if (command === "notes_sync_task") return { runId: null, running: false, state: "idle", conflictCount: 0, retryAfterSeconds: null };
    if (request.kind === "history") return [];
    if (request.kind === "scheduleStatus") return null;
    if (request.kind === "status") return { ...configured, syncAvailable: true };
    if (request.kind !== "setSchedule") throw Error();
    changes.push(request.change);
    return { ...request.change, scene: request.sceneId, generation: String(changes.length) };
  });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Periodic sync is off.");
  fireEvent.change(view.getByLabelText("Interval in minutes"), { target: { value: "60" } });
  fireEvent.click(view.getByText("Enable periodic sync"));
  expect(changes).toEqual([]);
  fireEvent.click(view.getByText("Confirm periodic downloads and uploads"));
  fireEvent.click(await view.findByText("Pause periodic sync"));
  await view.findByText("Periodic sync is paused.");
  fireEvent.click(view.getByText("Turn off periodic sync"));
  await view.findByText("Periodic sync is off.");
  expect(changes).toEqual(["enabled", "paused", "off"].map((mode, i) => ({
    mode, revision: "revision-a", intervalMinutes: 60, expectedGeneration: i ? String(i) : null, confirmed: !i,
  })));
  expect(invoke.mock.calls.some(([, args]) => args.request.kind === "start")).toBe(false);
});

it("keeps a draft on same-workspace rerenders but clears it if a stable getter switches workspaces", async () => {
  let id = "workspace-a";
  const getWorkspaceId = () => id;
  const invoke = vi.fn(async (_command, { request }) => ({
    ...empty, connection: { ...empty.connection, username: request.workspaceId },
  }));
  const view = render(<NotesSyncTab getWorkspaceId={() => id} invoke={invoke} />);
  await view.findByDisplayValue("workspace-a");
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft-only" } });
  view.rerender(<NotesSyncTab getWorkspaceId={getWorkspaceId} invoke={invoke} />);
  expect(invoke).toHaveBeenCalledOnce();
  expect(view.getByDisplayValue("draft-only")).toBeTruthy();
  id = "workspace-b";
  view.rerender(<NotesSyncTab getWorkspaceId={getWorkspaceId} invoke={invoke} />);
  expect(view.queryByDisplayValue("draft-only")).toBeNull();
  await view.findByDisplayValue("workspace-b");
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("clears old secrets when a save rejects after the workspace changes", async () => {
  let id = "workspace-a", reject!: (error: Error) => void;
  const invoke = vi.fn(async (_command, { request }) => request.kind === "save"
    ? new Promise((_, fail) => { reject = fail; })
    : { ...empty, connection: { ...empty.connection, username: request.workspaceId } });
  const view = render(<NotesSyncTab getWorkspaceId={() => id} invoke={invoke} />);
  await view.findByDisplayValue("workspace-a");
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "sample-only" } });
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByLabelText("Show recovery code"));
  fireEvent.click(view.getByText("Save cloud sync settings"));
  id = "workspace-b";
  await act(async () => { reject(Error("notes_sync_settings_changed")); });
  expect(view.queryByDisplayValue("sample-only")).toBeNull();
  expect(view.queryByDisplayValue(recoveryCode)).toBeNull();
  expect(view.queryByRole("alert")).toBeNull();
  await view.findByDisplayValue("workspace-b");
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).type).toBe("password");
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "save", "status"]);
});

const enabled = { generation: "g1", mode: "enabled", intervalMinutes: 60, revision: "revision-a", scene: "programming" };

function scheduleHost(read: () => Promise<unknown>, change: () => Promise<unknown>) {
  return vi.fn(async (command, { request }) => {
    if (command === "notes_sync_task") return { runId: null, running: false, state: "idle", conflictCount: 0, retryAfterSeconds: null };
    if (request.kind === "scheduleStatus") return read();
    if (request.kind === "setSchedule") return change();
    if (request.kind === "status") return { ...configured, syncAvailable: true };
    throw Error("unexpected request");
  });
}

it("refreshes the new scene's task and schedule without discarding workspace settings", async () => {
  let scene = "programming";
  const invoke = scheduleHost(async () => null, vi.fn());
  const view = render(<NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />);
  await view.findByText("No sync is running.");
  await view.findByText("Periodic sync is off.");
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: "draft-user" } });
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft-password" } });
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  invoke.mockClear();
  scene = "writing";
  await act(async () => { fireEvent.click(view.getByText("Refresh sync status")); });
  expect((view.getByLabelText("WebDAV username") as HTMLInputElement).value).toBe("draft-user");
  expect(view.getByDisplayValue("draft-password")).toBeTruthy();
  expect(view.getByDisplayValue(recoveryCode)).toBeTruthy();
  expect((view.getByText("Sync now") as HTMLButtonElement).disabled).toBe(true);
  expect(invoke).toHaveBeenCalledTimes(2);
  const scope = { sceneId: scene, workspaceId: workspace() };
  expect(invoke).toHaveBeenCalledWith("notes_sync_task", { request: { ...scope, kind: "status" } });
  expect(invoke).toHaveBeenCalledWith("notes_sync_settings", { request: { ...scope, kind: "scheduleStatus" } });
});

it("keeps task and schedule on the same scene when an old task read finishes after a switch", async () => {
  let scene = "programming", finish!: (value: unknown) => void;
  const idle = { runId: null, running: false, state: "idle", conflictCount: 0, retryAfterSeconds: null };
  const invoke = vi.fn(async (command, { request }) => {
    if (command === "notes_sync_task") return request.sceneId === "writing"
      ? idle : new Promise(resolve => { finish = resolve; });
    if (request.kind === "scheduleStatus") return request.sceneId === "writing" ? null : enabled;
    if (request.kind === "status") return { ...configured, syncAvailable: true };
    throw Error("unexpected request");
  });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />);
  await view.findByText("Periodic sync is on.");
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: "draft-user" } });
  scene = "writing";
  await act(async () => { finish(idle); });
  expect(view.getByText("Periodic sync is off.")).toBeTruthy();
  await act(async () => { fireEvent.click(view.getByText("Refresh sync status")); });
  expect(view.queryByText("Periodic sync is on.")).toBeNull();
  expect(view.getByText("Periodic sync is off.")).toBeTruthy();
  expect(view.getByText("No sync is running.")).toBeTruthy();
  expect(view.getByDisplayValue("draft-user")).toBeTruthy();
  expect(invoke.mock.calls.filter(([, args]) => args.request.kind === "scheduleStatus")
    .map(([, args]) => args.request.sceneId)).toEqual(["programming", "writing"]);
});

it("rechecks the scene when the old schedule returns late, without granting a policy", async () => {
  let scene = "programming", finish!: (value: unknown) => void;
  const read = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(null);
  const change = vi.fn();
  const invoke = scheduleHost(read, change);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />);
  await view.findByText("No sync is running.");
  scene = "writing";
  await act(async () => { finish(enabled); });
  await view.findByText("Periodic sync is off.");
  expect(view.queryByRole("alert")).toBeNull();
  expect(invoke).toHaveBeenCalledWith("notes_sync_task", {
    request: { kind: "status", sceneId: scene, workspaceId: workspace() },
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(change).not.toHaveBeenCalled();
});

it("refreshes instead of pausing another scene's schedule", async () => {
  let scene = "programming";
  const change = vi.fn();
  const invoke = scheduleHost(async () => scene === "programming" ? enabled : null, change);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} getSceneId={() => scene} invoke={invoke} />);
  await view.findByText("Periodic sync is on.");
  scene = "writing";
  fireEvent.click(view.getByText("Pause periodic sync"));
  await view.findByText("Periodic sync is off.");
  expect(change).not.toHaveBeenCalled();
  expect(invoke.mock.calls.every(([, args]) => ["status", "scheduleStatus"].includes(args.request.kind))).toBe(true);
});

it("does not let an earlier refresh confirmation discard later edits", async () => {
  let finish!: (answer: boolean) => void;
  const confirm = vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const invoke = vi.fn().mockResolvedValue(empty);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: "pending" } });
  fireEvent.click(view.getByText("Refresh"));
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  await act(async () => { finish(true); });
  expect(invoke).toHaveBeenCalledOnce();
  expect(view.getByDisplayValue("pending")).toBeTruthy();
  expect(view.getByDisplayValue(recoveryCode)).toBeTruthy();
  await act(async () => { fireEvent.click(view.getByText("Refresh")); });
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(view.queryByDisplayValue(recoveryCode)).toBeNull();
});

it("clears the previous workspace's input when a task refresh detects a new workspace", async () => {
  let id = "workspace-a";
  const invoke = scheduleHost(async () => null, vi.fn());
  const view = render(<NotesSyncTab getWorkspaceId={() => id} invoke={invoke} />);
  await view.findByText("No sync is running.");
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByLabelText("Show recovery code"));
  invoke.mockClear();
  id = "workspace-b";
  await act(async () => { fireEvent.click(view.getByText("Refresh sync status")); });
  const input = view.getByLabelText("Recovery code") as HTMLInputElement;
  expect(input.value).toBe("");
  expect(input.type).toBe("password");
  expect(invoke).toHaveBeenCalledWith("notes_sync_settings", { request: { workspaceId: id, kind: "status" } });
  expect(invoke.mock.calls.every(([, args]) => args.request.workspaceId === id)).toBe(true);
});

it("does not let an old rejected prompt release a newer refresh confirmation", async () => {
  let rejectFirst!: (error: Error) => void, finishSecond!: (answer: boolean) => void;
  const confirm = vi.fn()
    .mockImplementationOnce(() => new Promise<boolean>((_, reject) => { rejectFirst = reject; }))
    .mockImplementationOnce(() => new Promise<boolean>(resolve => { finishSecond = resolve; }));
  vi.stubGlobal("confirm", confirm);
  const invoke = vi.fn().mockResolvedValue(empty);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  const refresh = view.getByText("Refresh");
  const input = view.getByLabelText("WebDAV username");
  fireEvent.change(input, { target: { value: "first" } });
  fireEvent.click(refresh);
  fireEvent.change(input, { target: { value: "second" } });
  fireEvent.click(refresh);
  expect(confirm).toHaveBeenCalledTimes(2);
  await act(async () => { rejectFirst(Error("dismissed")); });
  fireEvent.click(refresh);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.getByDisplayValue("second")).toBeTruthy();
  await act(async () => { finishSecond(true); });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(view.queryByDisplayValue("second")).toBeNull();
});

it("retries just the periodic status without losing settings or claiming a failed pause succeeded", async () => {
  const read = vi.fn().mockResolvedValueOnce(enabled).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({ ...enabled, mode: "paused", generation: "g2" });
  const change = vi.fn().mockRejectedValue(Error("receipt lost"));
  const invoke = scheduleHost(read, change);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  fireEvent.click(await view.findByText("Pause periodic sync"));
  await view.findByRole("alert");
  expect(view.queryByText("Periodic sync is on.")).toBeNull();
  expect(view.queryByText("Periodic sync is paused.")).toBeNull();
  fireEvent.change(view.getByLabelText("WebDAV username"), { target: { value: "draft-user" } });
  fireEvent.click(view.getByText("Retry"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  fireEvent.click(await view.findByText("Retry"));
  await view.findByText("Periodic sync is paused.");
  expect(view.getByDisplayValue("draft-user")).toBeTruthy();
  expect(change).toHaveBeenCalledOnce();
  expect(invoke.mock.calls.filter(([, args]) => args.request.kind === "status")).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([undefined, {}, { ...enabled, scene: "other" }, { ...enabled, mode: "unknown" }, { ...enabled, intervalMinutes: 0 }])(
  "does not claim periodic sync is on or off for an invalid policy %j", async policy => {
    const invoke = scheduleHost(async () => policy, vi.fn());
    const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
    await view.findByRole("alert");
    expect(view.queryByText(/Periodic sync is/)).toBeNull();
    expect(view.getByText("Retry")).toBeTruthy();
  },
);

it("rejects a periodic change receipt for another revision", async () => {
  const invoke = scheduleHost(async () => null, async () => ({ ...enabled, revision: "stale" }));
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Periodic sync is off.");
  fireEvent.click(view.getByText("Enable periodic sync"));
  fireEvent.click(view.getByText("Confirm periodic downloads and uploads"));
  await view.findByRole("alert");
  expect(view.queryByText("Periodic sync is on.")).toBeNull();
});

it.each(["Save cloud sync settings", "Create recovery code"])("keeps input when %s returns an incomplete receipt", async button => {
  const invoke = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce({ state: "configured" });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByText("Cloud sync is not configured.");
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.click(view.getByText(button));
  if (button === "Create recovery code") fireEvent.click(view.getByText("Confirm replacement"));
  await view.findByText(button === "Save cloud sync settings"
    ? "Could not verify the saved sync destination. Refresh settings before continuing."
    : "Could not read or save cloud sync settings.");
  expect(view.getByDisplayValue(recoveryCode)).toBeTruthy();
  expect(view.queryByText(/credentials are saved/)).toBeNull();
});

it("keeps the entered recovery code and blocks repeat writes when save returns a different library", async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const invoke = vi.fn().mockResolvedValueOnce(configured)
    .mockResolvedValueOnce({ ...configured, connection: { ...connection, vaultId: "unexpected" } })
    .mockResolvedValueOnce(configured);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByDisplayValue(connection.endpoint);
  fireEvent.change(view.getByLabelText("Recovery code"), { target: { value: recoveryCode } });
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft" } });
  fireEvent.click(view.getByText("Save cloud sync settings"));
  await view.findByText("Could not verify the saved sync destination. Refresh settings before continuing.");
  expect(document.activeElement).toBe(view.getByRole("alert"));
  expect(view.queryByDisplayValue("unexpected")).toBeNull();
  expect(view.getByDisplayValue(connection.vaultId)).toBeTruthy();
  expect(view.getByDisplayValue("draft")).toBeTruthy();
  fireEvent.click(view.getByLabelText("Show recovery code"));
  expect((view.getByDisplayValue(recoveryCode) as HTMLInputElement).type).toBe("text");
  fireEvent.submit(view.container.querySelector("form")!);
  await act(async () => { fireEvent.click(view.getByText("Refresh")); });
  expect(confirm).toHaveBeenCalledOnce();
  expect(view.getByDisplayValue(recoveryCode)).toBeTruthy();
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.click(view.getByText("Refresh"));
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect(view.queryByDisplayValue(recoveryCode)).toBeNull();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "save", "status"]);
});

it.each([
  { revision: "   " }, { revision: null, state: "credentialsMissing" }, { state: "unconfigured" },
  { passwordConfigured: false }, { keyConfigured: false }, { credentialStorage: "disabled" },
  { state: "credentialsMissing" }, { state: "credentialsMissing", keyConfigured: "false" },
])("does not accept an inconsistent save result %j", async overrides => {
  const invoke = vi.fn().mockResolvedValueOnce(configured).mockResolvedValueOnce({ ...configured, ...overrides });
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  await view.findByDisplayValue(connection.endpoint);
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft" } });
  fireEvent.click(view.getByText("Save cloud sync settings"));
  await view.findByRole("alert");
  expect(view.queryByText(/credentials are saved/)).toBeNull();
  expect((view.getByDisplayValue("draft") as HTMLInputElement).readOnly).toBe(true);
  expect((view.getByText("Save cloud sync settings") as HTMLButtonElement).disabled).toBe(true);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("accepts an equivalent HTTPS origin but keeps the saved WebDAV path", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(configured).mockResolvedValueOnce(configured);
  const view = render(<NotesSyncTab getWorkspaceId={workspace} invoke={invoke} />);
  const input = await view.findByDisplayValue(connection.endpoint);
  fireEvent.change(input, { target: { value: "https://FIXTURE.invalid:443/dav/" } });
  fireEvent.click(view.getByText("Save cloud sync settings"));
  await view.findByDisplayValue(connection.endpoint);
  expect(view.queryByRole("alert")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
});
