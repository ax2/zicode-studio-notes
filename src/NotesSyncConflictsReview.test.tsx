import { fixture } from "./notes-sync-conflicts.fixture";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { watchNotesSyncLocalChanges } from "@zicode/studio-sdk";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import { NotesSyncConflictsReview } from "./NotesSyncConflictsReview";

function responseFor(kind: unknown) {
  if (kind === "list" || kind === "detail" || kind === "apply") return fixture.responses[kind];
  throw Error("Unexpected conflict request");
}

const { workspaceId, sceneId, revision, runId } = fixture.requests.list;
afterEach(cleanup);
function setup(stale = false) {
  setLocale("en");
  const onApplied = vi.fn();
  const invoke = vi.fn(async (_: string, args: {request: Record<string, unknown>}) => {
    const value = responseFor(args.request.kind);
    return stale ? {...value, revision: "other"} : value;
  });
  const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
    invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={() => {}}/>);
  return {view,invoke,onApplied};
}
it("compares both full versions and requires explicit local confirmation without starting a sync", async () => {
  const {view,invoke,onApplied} = setup();
  fireEvent.click(await view.findByRole("button", {name:"Compare versions"}));
  await view.findByText("Local synthetic body"); await view.findByText("Cloud synthetic body");
  fireEvent.change(view.getByRole("combobox"), {target:{value:"both"}});
  fireEvent.click(view.getByRole("button", {name:"Review choices"}));
  expect(invoke.mock.calls).toHaveLength(2);
  fireEvent.click(view.getByRole("button", {name:"Confirm and save locally"}));
  await waitFor(() => expect(onApplied).toHaveBeenCalledWith(fixture.responses.apply));
  expect(invoke.mock.calls).toEqual((["list","detail","apply"] as const).map(kind => ["notes_sync_conflicts", {request:fixture.requests[kind]}]));
});
it("rejects a review captured for another configuration", async () => {
  const {view,invoke,onApplied} = setup(true);
  await view.findByRole("alert");
  expect(view.queryByRole("combobox")).toBeNull();
  expect(onApplied).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("keeps the review open until an explicitly confirmed local save reports its result", async () => {
  setLocale("en");
  let finish!: (value: unknown) => void;
  const onApplied = vi.fn(), onClose = vi.fn();
  const invoke = vi.fn(async (_: string, args: {request: Record<string, unknown>}) => {
    if (args.request.kind === "apply") return new Promise(resolve => { finish = resolve; });
    return responseFor(args.request.kind);
  });
  const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
    invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={onClose} />);
  fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
  fireEvent.click(view.getByRole("button", { name: "Review choices" }));
  fireEvent.click(view.getByRole("button", { name: "Confirm and save locally" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  const close = view.getByRole("button", { name: "Close conflict review" }) as HTMLButtonElement;
  expect(close.disabled).toBe(true);
  fireEvent.click(close);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => finish(fixture.responses.apply));
  await waitFor(() => expect(onApplied).toHaveBeenCalledOnce());
  expect(close.disabled).toBe(false);
});

it("lets the user close while a read is pending, without applying choices", async () => {
  setLocale("en");
  let finish!: (value: unknown) => void;
  const onClose = vi.fn();
  const invoke = vi.fn(async () => new Promise(resolve => { finish = resolve; }));
  const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
    invoke={invoke} libraryId="synthetic-library" onApplied={vi.fn()} onClose={onClose} />);
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  fireEvent.click(view.getByRole("button", { name: "Close conflict review" }));
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();
  await act(async () => finish(fixture.responses.list));
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("allows close after an uncertain save failure without reporting success", async () => {
  setLocale("en");
  let fail!: (reason: Error) => void;
  const onApplied = vi.fn(), onClose = vi.fn();
  const invoke = vi.fn(async (_: string, args: {request: Record<string, unknown>}) => {
    if (args.request.kind === "apply") return new Promise((_resolve, reject) => { fail = reject; });
    return responseFor(args.request.kind);
  });
  const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
    invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={onClose} />);
  fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
  fireEvent.click(view.getByRole("button", { name: "Review choices" }));
  fireEvent.click(view.getByRole("button", { name: "Confirm and save locally" }));
  await waitFor(() => expect(fail).toBeTypeOf("function"));
  await act(async () => fail(new Error("response lost")));
  await view.findByRole("alert");
  fireEvent.click(view.getByRole("button", { name: "Close conflict review" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onApplied).not.toHaveBeenCalled();
  expect(invoke.mock.calls.filter(([, args]) => args.request.kind === "apply")).toHaveLength(1);
});

it("refreshes only the original workspace after a committed local resolution loses its receipt", async () => {
  setLocale("en");
  let saved = { id: "note", notebookId: "book", title: "Before", content: "Saved before", tags: [], version: 1 };
  const list = vi.fn(async () => ({ snapshot: { notebooks: [{ id: "book", title: "Book" }], notes: [{ ...saved }], tags: [] } }));
  const otherList = vi.fn(list);
  const save = vi.fn();
  const gateway = { list, save, get: async () => ({ note: { ...saved } }), knowledge: async () => ({ snapshot: { links: [] } }) } as unknown as NotesGatewayLike;
  const otherGateway = { ...gateway, list: otherList } as NotesGatewayLike;
  const store = createNotesStore({ gateway, getTarget: () => ({ workspaceId, sceneId }) });
  const other = createNotesStore({ gateway: otherGateway, getTarget: () => ({ workspaceId: "other", sceneId }) });
  await store.getState().load(); await store.getState().selectNote(saved);
  store.getState().setDraft({ content: "Unsaved author text" }); store.getState().cancelAutosave();
  const stop = watchNotesSyncLocalChanges(() => workspaceId, () => store.getState().load({ preserveSelection: true }));
  const stopOther = watchNotesSyncLocalChanges(() => "other", () => other.getState().load({ preserveSelection: true }));
  const onApplied = vi.fn();
  const invoke = vi.fn(async (_: string, args: {request: Record<string, unknown>}) => {
    if (args.request.kind === "apply") { saved = { ...saved, title: "Resolved on disk", version: 2 }; throw Error("response lost"); }
    return responseFor(args.request.kind);
  });
  try {
    const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
      invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={() => {}} />);
    fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
    fireEvent.click(view.getByRole("button", { name: "Review choices" }));
    fireEvent.click(view.getByRole("button", { name: "Confirm and save locally" }));
    await view.findByRole("alert");
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(store.getState().snapshot.notes[0]?.title).toBe("Resolved on disk"));
    expect(store.getState().draftContent).toBe("Unsaved author text");
    expect(store.getState().dirty).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(otherList).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(invoke.mock.calls.filter(([, args]) => args.request.kind === "apply")).toHaveLength(1);
    expect(view.getByRole("alert").textContent).toContain("could not be confirmed");
  } finally { stop(); stopOther(); store.getState().destroy(); other.getState().destroy(); }
});

it("refreshes the original workspace when an uncertain apply fails after leaving settings", async () => {
  setLocale("en");
  let fail!: (reason: Error) => void;
  const refreshed = vi.fn(async () => {}), unrelated = vi.fn(async () => {}), onApplied = vi.fn();
  const stop = watchNotesSyncLocalChanges(() => workspaceId, refreshed);
  const stopOther = watchNotesSyncLocalChanges(() => "other", unrelated);
  const invoke = vi.fn(async (_: string, args: {request: Record<string, unknown>}) => {
    if (args.request.kind === "apply") return new Promise((_resolve, reject) => { fail = reject; });
    return responseFor(args.request.kind);
  });
  try {
    const view = render(<NotesSyncConflictsReview scope={{workspaceId,sceneId,revision,runId}} enabled current={() => true}
      invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={() => {}} />);
    fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
    fireEvent.click(view.getByRole("button", { name: "Review choices" }));
    fireEvent.click(view.getByRole("button", { name: "Confirm and save locally" }));
    await waitFor(() => expect(fail).toBeTypeOf("function"));
    view.unmount();
    await act(async () => fail(Error("response lost")));
    expect(refreshed).toHaveBeenCalledOnce();
    expect(unrelated).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(invoke.mock.calls.filter(([, args]) => args.request.kind === "apply")).toHaveLength(1);
  } finally { stop(); stopOther(); }
});
