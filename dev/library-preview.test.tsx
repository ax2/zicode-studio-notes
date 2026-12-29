import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "@zicode/studio-sdk";
import { NotesImportPreview } from "../src/NotesImportPreview";
import { NoteTransferActions } from "../src/NoteTransferActions";
import { createNotesStore, type ExternalNotesPreview } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

function sample(): ExternalNotesPreview {
  return {
    digest: "first",
    preview: [
      { id: "one", title: "旅行", noteCount: 1, attachmentCount: 0, titleExists: false },
      { id: "two", title: "苏州", parentId: "one", noteCount: 0, attachmentCount: 0, titleExists: true },
      { id: "three", title: "散步", parentId: "two", noteCount: 2, attachmentCount: 3, titleExists: true, conflicts: [
        { title: "平江路", sameTitle: true, sameContent: false, existingNotebook: "散步", existingTitle: "平江路" },
      ] },
      { id: "four", title: "杭州", parentId: "one", noteCount: 3, attachmentCount: 2, titleExists: false },
      { id: "five", title: "散步", parentId: "four", noteCount: 0, attachmentCount: 0, titleExists: false },
    ],
    warnings: ["原始链接已保留"],
  };
}

async function setup(report = sample()) {
  const file = new File(["example"], "手册.jex");
  const gateway = createGateway(false);
  const chooseFile = vi.fn(async () => file);
  const read = vi.fn<NonNullable<typeof gateway.importExternal>>().mockResolvedValue(report);
  const store = createNotesStore({
    isolated: true, gateway: { ...gateway, importExternal: read }, chooseFile, notify: vi.fn(),
    getTarget: () => ({ sceneId: "programming", workspaceId: "library-preview" }),
  });
  await store.getState().load();
  await store.getState().selectNote(store.getState().snapshot.notes[0]);
  const view = render(<><NoteTransferActions store={store} /><NotesImportPreview store={store} /></>);
  const button = (key: string) => view.getByRole("button", { name: t(key) }) as HTMLButtonElement;
  fireEvent.click(view.getByText(t("Import notes")));
  fireEvent.click(button("Import notes from a file"));
  const region = await view.findByRole("region", { name: t("Notes import preview") });
  expect(chooseFile).toHaveBeenCalledWith(".jex,.enex,.html,.htm,.txt,.md,.markdown");
  return { file, store, read, view, panel: within(region), button };
}

it("re-previews the selected file in the new language without committing it", async () => {
  const original = getLocale();
  const { file, store, read, view, button } = await setup();
  try {
    const localized = { ...sample(), warnings: ["Links preserved"], digest: "localized" };
    read.mockResolvedValueOnce(localized);
    setLocale("en");
    view.rerender(<><NoteTransferActions store={store} /><NotesImportPreview store={store} /></>);
    await waitFor(() => expect(store.getState().externalImport?.report).toBe(localized));
    expect(view.getByText("Links preserved")).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file);
    fireEvent.click(button("Import new copies"));
    await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "localized", undefined));
  } finally {
    setLocale(original);
  }
});

it("summarizes the entire library and distinguishes duplicate leaf names without filtering the import", async () => {
  const { panel, button, read, file } = await setup();
  expect(panel.getByRole("heading")).toBe(document.activeElement);
  expect(panel.getAllByRole("definition").map(node => node.textContent)).toEqual(["5", "6", "5", "1"]);
  expect(panel.getByText("原始链接已保留").closest("details")?.open).toBe(true);
  expect(panel.getByText("旅行 / 杭州 / 散步")).toBeTruthy();
  fireEvent.click(button("Conflicts only"));
  expect(panel.queryByText("旅行 / 杭州 / 散步")).toBeNull();
  expect(panel.getByText("旅行 / 苏州 / 散步")).toBeTruthy();
  const input = panel.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "杭州" } });
  expect(panel.getByText(t("No matching notebooks"))).toBeTruthy();
  expect(panel.getByRole("status").textContent).toContain("0 / 5");
  fireEvent.click(button("Show all notebooks"));
  expect(panel.getByText("旅行 / 杭州 / 散步")).toBeTruthy();
  fireEvent.change(input, { target: { value: "苏州/散步" } });
  expect(panel.getByRole("status").textContent).toContain("1 / 5");
  fireEvent.change(input, { target: { value: "苏州" } });
  expect(panel.getByRole("status").textContent).toContain("2 / 5");
  fireEvent.click(button("Import new copies"));
  await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "first", undefined));
});

it("disallows skip on incomplete review and preserves the open editor on cancellation", async () => {
  const { panel, button, read, store } = await setup({ ...sample(), duplicateReviewIncomplete: true });
  const before = store.getState().selectedNote;
  expect(panel.queryByRole("button", { name: t("Skip conflicting notes") })).toBeNull();
  expect(button("Import new copies")).toBeTruthy();
  await act(() => store.getState().commitExternalImport(undefined, "skip"));
  fireEvent.click(button("Cancel"));
  await act(() => store.getState().commitExternalImport());
  expect(store.getState().selectedNote).toBe(before);
  expect(store.getState().externalImport).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});

it("preserves duplicate rows while filtering, restores the scroll origin and focuses only a new report", async () => {
  const report = sample();
  const book = report.preview[2];
  const conflict = book.conflicts![0];
  book.conflicts = [{ ...conflict, title: "夜游" }, conflict, { ...conflict }];
  book.entries = Array.from({ length: 2 }, () => ({ title: "平江路", snippet: "同一条路" }));
  report.warnings = ["同名", "同名"];
  const { panel, store, read, button } = await setup(report);
  try {
    const region = panel.getByRole("region", { name: t("Notebooks") });
    const input = panel.getByRole("searchbox");
    expect(panel.getAllByText("同名")).toHaveLength(2);
    const matches = () => panel.getAllByText("平江路").filter(node => !node.closest(".notes-review-entries"));
    const originals = matches();
    expect(originals).toHaveLength(2);
    region.scrollTop = 23;
    input.focus();
    fireEvent.change(input, { target: { value: "平江路" } });
    expect(document.activeElement).toBe(input);
    expect(region.scrollTop).toBe(0);
    expect(panel.getAllByText("同一条路")).toHaveLength(2);
    expect(matches()[0]).toBe(originals[0]);
    expect(matches()[1]).toBe(originals[1]);
    region.scrollTop = 15;
    fireEvent.click(button("Conflicts only"));
    expect(region.scrollTop).toBe(0);
    expect(matches()[0]).toBe(originals[0]);
    read.mockResolvedValueOnce({ ...report, digest: "new" });
    await act(() => store.getState().refreshExternalImport());
    expect(document.activeElement).toBe(panel.getByRole("heading"));
    expect(read).toHaveBeenCalledTimes(2);
  } finally { store.getState().destroy(); }
});

it("requires renewed consent after a stale preview and commits once even on repeated clicks", async () => {
  const { store, panel, button, read, file } = await setup();
  const before = store.getState().selectedNote;
  const stale = "The selected files or existing notes changed after preview. Preview the import again.";
  read.mockRejectedValueOnce(Object.assign(new Error(stale), { code: "invalid_parameters" }));
  fireEvent.click(button("Import new copies"));
  expect((await panel.findByRole("alert")).textContent).toBe(t(stale));
  expect(document.activeElement).toBe(button("Refresh preview"));
  expect(panel.queryByRole("button", { name: t("Import new copies") })).toBeNull();
  const refreshed = { ...sample(), digest: "second" };
  read.mockResolvedValueOnce(refreshed);
  fireEvent.click(button("Refresh preview"));
  await waitFor(() => expect(store.getState().externalImport?.report).toBe(refreshed));
  expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file);
  let finish!: () => void;
  read.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ...refreshed, notebooks: [], skippedNotes: 1 });
  }));
  const skip = button("Skip conflicting notes");
  fireEvent.click(skip);
  expect(skip.disabled).toBe(true);
  expect(button("Cancel").disabled).toBe(true);
  fireEvent.click(skip);
  store.getState().cancelExternalImport();
  await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "second", undefined, "skip"));
  expect(store.getState().externalImport?.report).toBe(refreshed);
  await act(async () => finish());
  expect(read).toHaveBeenCalledTimes(4);
  expect(store.getState().externalImport).toBeNull();
  expect(store.getState().selectedNote).toBe(before);
});

it("updates duplicate warnings per notebook and preserves a valid selection on refresh", async () => {
  const report = {
    ...sample(), sample: { title: "午后", text: "观荷" },
    targetNotebooks: [
      { id: "a", title: "行程", risk: { sameTitle: 1, sameContent: 2 } },
      { id: "b", title: "行程 (2)" },
    ],
  };
  const { panel, read, button, store, file } = await setup(report);
  try {
    const select = panel.getByRole("combobox") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "a" } });
    expect(panel.getByRole("status").textContent).toContain(t("Same title in this notebook ({count})").replace("{count}", "1"));
    expect(panel.getByRole("status").textContent).toContain(t("Same text in this notebook ({count})").replace("{count}", "2"));
    expect(panel.queryByRole("button", { name: t("Skip conflicting notes") })).toBeNull();
    fireEvent.change(select, { target: { value: "b" } });
    expect(panel.queryByRole("status")).toBeNull();
    read.mockRejectedValueOnce(new Error("changed"));
    fireEvent.click(button("Import the selected notes"));
    await panel.findByRole("alert");
    read.mockResolvedValueOnce({
      ...report, digest: "new", targetNotebooks: [{ id: "b", title: "新行程", risk: { sameTitle: 1, sameContent: 0 } }],
    });
    fireEvent.click(button("Refresh preview"));
    await waitFor(() => expect(panel.getByRole("status").textContent).toContain("1"));
    expect(select.value).toBe("b");
    expect(panel.getByText(/新行程/, { selector: "p" })).toBeTruthy();
    fireEvent.click(button("Add as a copy"));
    await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "new", "b"));
  } finally { store.getState().destroy(); }
});

it("keeps confirmation disabled when the selected notebook disappears after preview", async () => {
  const { panel, read, button, store } = await setup({ ...sample(), targetNotebooks: [{ id: "a", title: "旅行" }] });
  try {
    fireEvent.change(panel.getByRole("combobox"), { target: { value: "a" } });
    read.mockResolvedValueOnce({ ...sample(), digest: "empty", targetNotebooks: [] });
    await act(() => store.getState().refreshExternalImport());
    expect(panel.getByRole("alert").textContent).toBe(t("The import destination is no longer available"));
    expect(button("Import the selected notes").disabled).toBe(true);
    fireEvent.change(panel.getByRole("combobox"), { target: { value: "" } });
    expect(panel.queryByRole("alert")).toBeNull();
    expect(button("Import new copies").disabled).toBe(false);
    fireEvent.click(button("Cancel"));
    expect(read).toHaveBeenCalledTimes(2);
  } finally { store.getState().destroy(); }
});

it("offers copies or cancellation when skipping would have to guess a link target", async () => {
  const report = sample();
  report.ambiguousLinks = true;
  const conflict = report.preview[2].conflicts![0];
  conflict.candidateCount = 2;
  const { store, panel, button, read, file } = await setup(report);
  try {
    expect(panel.getByRole("status").textContent).toBe(t("Some links have multiple possible destinations. Import copies to keep links within this batch."));
    expect(panel.getByText(t("{count} existing notes match").replace("{count}", "2"), { exact: false })).toBeTruthy();
    expect(panel.queryByRole("button", { name: t("Skip conflicting notes") })).toBeNull();
    await store.getState().commitExternalImport(undefined, "skip");
    expect(read).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Import new copies"));
    await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, report.digest, undefined));
  } finally { store.getState().destroy(); }
});

it("bounds the initial list and makes every remaining notebook and conflict reachable", async () => {
  const book = sample().preview[2];
  const crowded = { ...book, noteCount: 60, conflicts: Array.from({ length: 60 }, (_, index) => ({
    ...book.conflicts![0], title: "日记 " + index,
  })) };
  const { panel, button } = await setup({ ...sample(), preview: [
    crowded, ...Array.from({ length: 40 }, (_, i) => ({ ...sample().preview[0], id: "row-" + i, title: "卷 " + i })),
  ] });
  expect(panel.queryByText("卷 39")).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: new RegExp(t("Show more notebooks")) }));
  expect(panel.getByText("卷 39")).toBeTruthy();
  fireEvent.click(button("Conflicts only"));
  expect(panel.queryByText("日记 59")).toBeNull();
  fireEvent.click(button("Show more conflicts"));
  fireEvent.click(button("Show more conflicts"));
  expect(panel.getByText("日记 59")).toBeTruthy();
});

it("previews matching titles beyond the first page and keeps the complete consent digest", async () => {
  const entries = Array.from({ length: 35 }, (_, i) => ({ title: "生长 " + i, snippet: "观察 " + i }));
  const { button, panel, read, file } = await setup({
    ...sample(), preview: [{ ...sample().preview[0], noteCount: entries.length, entries }],
  });
  const search = panel.getByRole("searchbox", { name: t("Find a path or note title") });
  fireEvent.change(search, { target: { value: "生长 32" } });
  expect(panel.getByText("观察 32")).toBeTruthy();
  expect(panel.queryByText("观察 2")).toBeNull();
  expect(panel.getByRole("status").textContent).toContain(t("Notes") + " 1 / 35");
  fireEvent.click(button("Import the selected notes"));
  await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "first", undefined));
});

it("previews the current notebook, defaults to append and sends an explicit overwrite only after review", async () => {
  const report = { ...sample(), updates: { matched: 1, ambiguous: false } };
  const { panel, store, read, file, button } = await setup(report);
  try {
    const mode = (name: string) => panel.getByRole("radio", { name: t(name) }) as HTMLInputElement;
    expect(mode("Append").checked).toBe(true);
    fireEvent.click(mode("Overwrite"));
    expect(read).toHaveBeenCalledTimes(1);
    expect(panel.getByText(/Replace text and tags|将替换/).textContent).toMatch(/1.*5/);
    fireEvent.click(button("Confirm overwrite"));
    await waitFor(() => expect(read).toHaveBeenCalledWith("programming", "library-preview", file, "first", undefined, "overwrite"));
    await waitFor(() => expect(store.getState().externalImport).toBeNull());
  } finally { store.getState().destroy(); }
});
