import { fixture } from "./notes-sync-conflicts.fixture";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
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
function setup(stale = false, locale = "en") {
  setLocale(locale);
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
it("shows a disabled Chinese prompt until a conflict choice is made", async () => {
  const { view, invoke } = setup(false, "zh-CN");
  const prompt = await view.findByRole("option", { name: "选择一个选项" }) as HTMLOptionElement;
  expect(prompt.selected).toBe(true);
  expect(prompt.disabled).toBe(true);
  expect(invoke).toHaveBeenCalledOnce();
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

const sample = fixture.responses.list.rows[0];

function pagedReview(pages: unknown[][]) {
  setLocale("en");
  const onApplied = vi.fn();
  const invoke = vi.fn(async (_: string, { request }: { request: Record<string, unknown> }): Promise<unknown> => {
    if (request.kind === "apply") return fixture.responses.apply;
    if (request.kind === "detail") return fixture.responses.detail;
    let cursor = 0;
    for (const rows of pages) {
      if (cursor === request.cursor) {
        const total = pages.flat().length;
        return { runId, revision, total, rows, nextCursor: cursor + rows.length === total ? null : cursor + rows.length };
      }
      cursor += rows.length;
    }
    throw Error("Unexpected cursor");
  });
  const view = render(<NotesSyncConflictsReview scope={{ workspaceId, sceneId, revision, runId }} enabled
    current={() => true} invoke={invoke} libraryId="synthetic-library" onApplied={onApplied} onClose={() => {}} />);
  return { view, invoke, onApplied };
}

it("reviews deleted and missing choices across pages, focuses the exact row and submits only corrected choices", async () => {
  const deleted = { ...sample, id: "deleted", notebookTitle: "Projects", remote: { ...sample.remote, deleted: true } };
  const missing = { ...sample, id: "missing", notebookTitle: "Archive", local: { ...sample.local, exists: false } };
  const { view, invoke, onApplied } = pagedReview([[sample, deleted], [missing]]);
  const first = await view.findAllByRole("combobox");
  fireEvent.change(first[0], { target: { value: "local" } });
  fireEvent.change(first[1], { target: { value: "remote" } });
  fireEvent.click(view.getByText("Next page"));
  await view.findByText("Archive");
  fireEvent.change(view.getByRole("combobox"), { target: { value: "local" } });
  fireEvent.click(view.getByText("Review choices"));
  const warnings = within(view.getByRole("region", { name: "Deleted or missing versions selected: 2" }));
  expect(warnings.getByText("Projects")).toBeTruthy();
  expect(warnings.getByText("Local title")).toBeTruthy();
  expect(warnings.getByText("Cloud version is deleted.")).toBeTruthy();
  expect(warnings.getByText("Local version is missing.")).toBeTruthy();
  fireEvent.click(warnings.getAllByRole("button", { name: /Change choice/ })[0]);
  const choices = view.getAllByRole("combobox") as HTMLSelectElement[];
  expect(document.activeElement).toBe(choices[1]);
  expect(choices.map(c => c.value)).toEqual(["local", "remote"]);
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  fireEvent.change(choices[1], { target: { value: "both" } });
  fireEvent.click(view.getByText("Review choices"));
  const remaining = within(view.getByRole("region", { name: "Deleted or missing versions selected: 1" }));
  fireEvent.click(remaining.getByRole("button", { name: /Change choice/ }));
  const last = view.getByRole("combobox") as HTMLSelectElement;
  expect(document.activeElement).toBe(last);
  expect(last.value).toBe("local");
  fireEvent.change(last, { target: { value: "remote" } });
  fireEvent.click(view.getByText("Review choices"));
  expect(view.queryByText(/Deleted or missing versions selected/)).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.click(view.getByText("Confirm and save locally"));
  await waitFor(() => expect(onApplied).toHaveBeenCalledOnce());
  expect(invoke.mock.calls.map(([, a]) => a.request.kind)).toEqual(["list", "list", "apply"]);
  expect(invoke.mock.calls[2][1].request.choices).toEqual([
    { id: sample.id, choice: "local" }, { id: "deleted", choice: "both" }, { id: "missing", choice: "remote" },
  ]);
});

it.each([["local", "deleted"], ["remote", "deleted"], ["local", "exists"], ["remote", "exists"]] as const)(
  "blocks confirmation when %s %s differs in the comparison", async (side, flag) => {
    const { view, invoke } = pagedReview([[{ ...sample, [side]: { ...sample[side], [flag]: !sample[side][flag] } }]]);
    fireEvent.change(await view.findByRole("combobox"), { target: { value: side } });
    await act(async () => { fireEvent.click(view.getByText("Compare versions")); });
    expect(view.queryByText("Cloud synthetic body")).toBeNull();
    expect(view.getByRole("alert")).toBeTruthy();
    expect((view.getByText("Review choices") as HTMLButtonElement).disabled).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

it.each([
  ["notebook", { ...sample, notebookTitle: "Different notebook" }],
  ["local title", { ...sample, local: { ...sample.local, title: "Other local title" } }],
  ["cloud title", { ...sample, remote: { ...sample.remote, title: "Other cloud title" } }],
  ["local size", { ...sample, local: { ...sample.local, byteLength: 0 } }],
  ["cloud size", { ...sample, remote: { ...sample.remote, byteLength: 1 } }],
  ["local digest", { ...sample, local: { ...sample.local, sha256: "c".repeat(64) } }],
  ["cloud digest", { ...sample, remote: { ...sample.remote, sha256: "d".repeat(64) } }],
] as const)("keeps choices but blocks confirmation when the detail disagrees on %s", async (_, row) => {
  const { view, invoke, onApplied } = pagedReview([[row]]);
  const picker = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: "both" } });
  fireEvent.click(view.getByText("Review choices"));
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  await act(async () => { fireEvent.click(view.getByText("Compare versions")); });
  expect(view.queryByText("Confirm and save locally")).toBeNull();
  expect(view.queryByText("Cloud synthetic body")).toBeNull();
  expect(view.queryByText("Local synthetic body")).toBeNull();
  expect(view.getByRole("alert").textContent).toContain("changed");
  expect(picker.value).toBe("both");
  expect(picker.matches(":disabled")).toBe(true);
  expect(view.getByText("Review choices").matches(":disabled")).toBe(true);
  expect(onApplied).not.toHaveBeenCalled();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["list", "detail"]);
});

it("checks an attachment against its own page and blocks a mismatched cloud digest", async () => {
  const attachment = { ...sample, kind: "attachment" };
  const { view, invoke } = pagedReview([[{ ...sample, id: "earlier" }], [attachment]]);
  fireEvent.change(await view.findByRole("combobox"), { target: { value: "both" } });
  fireEvent.click(view.getByText("Next page"));
  await view.findByText("Previous page");
  fireEvent.change(view.getByRole("combobox"), { target: { value: "remote" } });
  const detail = fixture.responses.detail;
  invoke.mockResolvedValueOnce({ ...detail, item: { ...detail.item, kind: "attachment",
    remote: { ...detail.item.remote, sha256: "e".repeat(64) } } });
  fireEvent.click(view.getByText("Compare versions"));
  await view.findByRole("alert");
  expect(view.getByText("Choices: 2 / 2")).toBeTruthy();
  expect(view.queryByRole("region", { name: "Compare conflict versions" })).toBeNull();
  expect(view.getByText("Review choices").matches(":disabled")).toBe(true);
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["list", "list", "detail"]);
});

it("allows richer details for an older summary and equivalent hex case", async () => {
  const { view } = pagedReview([[{ ...sample,
    local: { exists: true, deleted: false },
    remote: { ...sample.remote, sha256: sample.remote.sha256.toUpperCase() },
  }]]);
  fireEvent.click(await view.findByText("Compare versions"));
  await view.findByText("Cloud synthetic body");
  expect(view.getByText("Local synthetic body")).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
});

it("does not accept a detail that drops a previously listed digest", async () => {
  const { view, invoke } = pagedReview([[sample]]);
  const compare = await view.findByText("Compare versions");
  const detail = fixture.responses.detail;
  invoke.mockResolvedValueOnce({ ...detail, item: { ...detail.item, local: { ...detail.item.local, sha256: undefined } } });
  fireEvent.click(compare);
  await view.findByRole("alert");
  expect(view.queryByText("Cloud synthetic body")).toBeNull();
});

it("groups long warning lists and returns to a same-page choice without rereading", async () => {
  const rows = Array.from({ length: 9 }, (_, index) => ({
    ...sample, id: String(index), notebookTitle: "Book " + index,
    local: { ...sample.local, deleted: true }, remote: { ...sample.remote, exists: index !== 8 },
  }));
  const { view, invoke } = pagedReview([rows]);
  const pickers = await view.findAllByRole("combobox");
  pickers.forEach((picker, index) => {
    fireEvent.change(picker, { target: { value: index === 8 ? "remote" : "local" } });
  });
  fireEvent.click(view.getByText("Review choices"));
  const warnings = within(view.getByRole("region", { name: "Deleted or missing versions selected: 9" }));
  expect(warnings.getAllByText("Local version is deleted.")).toHaveLength(8);
  expect(warnings.queryByText("Book 8")).toBeNull();
  fireEvent.click(warnings.getByText("Next warnings"));
  expect(document.activeElement).toBe(warnings.getByRole("heading"));
  expect(warnings.getByText("Cloud version is missing.")).toBeTruthy();
  expect(warnings.getByText("Book 8")).toBeTruthy();
  fireEvent.click(warnings.getByText("Previous warnings"));
  expect(document.activeElement).toBe(warnings.getByRole("heading"));
  expect(warnings.getByText("Book 0")).toBeTruthy();
  fireEvent.click(warnings.getByRole("button", { name: /Change choice.*Book 5/ }));
  expect(document.activeElement).toBe(pickers[5]);
  expect(invoke).toHaveBeenCalledOnce();
});
