import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { getLocale, setLocale, t } from "@zicode/studio-sdk";
import { afterEach, expect, it } from "vitest";
import type { ExternalNotesPreview } from "../src/notesStore";
import { sample, setup } from "./library-preview-fixture";

afterEach(cleanup);

const spring = "旅行 / 春季";
const autumn = "旅行 / 秋季 $& {count}";
const updates = { matched: 0, ambiguous: false };
const risk = { sameTitle: 1, sameContent: 0 };

function single(): ExternalNotesPreview {
  return {
    digest: "first", updates, warnings: [], sample: { title: "清单", text: "登船地点" },
    preview: [{ id: "doc", title: "清单", noteCount: 1, attachmentCount: 0, titleExists: false }],
    targetNotebooks: [{ id: "a", title: spring, risk }, { id: "b", title: autumn, risk }],
  };
}

async function review(report = single()) {
  const fixture = await setup(report);
  const { panel } = fixture;
  const radio = (key: string) => panel.getByRole<HTMLInputElement>("radio", { name: t(key) });
  function select(id: string) {
    const notebook = panel.getByRole<HTMLSelectElement>("combobox");
    notebook.focus();
    fireEvent.change(notebook, { target: { value: id } });
    expect(document.activeElement).toBe(notebook);
    expect(notebook.value).toBe(id);
  }
  return { ...fixture, radio, select };
}

for (const mode of ["Merge", "Overwrite"] as const) {
  it("requires a new " + mode + " choice when switching notebooks or returning to the original", async () => {
    const { store, button, select, radio, read, file } = await review();
    try {
      select("a");
      fireEvent.click(radio(mode));
      select("b");
      expect(radio("Append").checked).toBe(true);
      select("a");
      expect(radio("Append").checked).toBe(true);
      fireEvent.click(radio(mode));
      select("");
      expect(radio("Append").checked).toBe(true);
      select("b");
      expect(read).toHaveBeenCalledTimes(1);
      fireEvent.click(button("Add as a copy"));
      await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "first", "b"));
    } finally { store.getState().destroy(); }
  });

  it("clears " + mode + " on a new report and does not rearm on a later matching digest", async () => {
    const { store, button, read, select, radio, panel } = await review();
    try {
      select("b");
      fireEvent.click(radio(mode));
      read.mockRejectedValueOnce(new Error("changed"));
      fireEvent.click(button(mode === "Merge" ? "Confirm merge" : "Confirm overwrite"));
      await panel.findByRole("alert");
      read.mockResolvedValueOnce({ ...single(), digest: "second" });
      fireEvent.click(button("Refresh preview"));
      await waitFor(() => expect(store.getState().externalImport?.report.digest).toBe("second"));
      expect(panel.getByRole<HTMLSelectElement>("combobox").value).toBe("b");
      expect(panel.getByRole("heading")).toBe(document.activeElement);
      expect(radio("Append").checked).toBe(true);
      await act(() => store.getState().refreshExternalImport());
      expect(store.getState().externalImport?.report.digest).toBe("first");
      expect(radio("Append").checked).toBe(true);
      fireEvent.click(button("Cancel"));
      expect(read).toHaveBeenCalledTimes(4);
    } finally { store.getState().destroy(); }
  });

  it("keeps " + mode + " only during the same batch review, even when filtering", async () => {
    const report = { ...sample(), updates: { matched: 1, ambiguous: false } };
    const { store, button, read, radio, panel } = await review(report);
    try {
      fireEvent.click(radio(mode));
      fireEvent.change(panel.getByRole("searchbox"), { target: { value: "杭州" } });
      fireEvent.click(button("Conflicts only"));
      read.mockResolvedValueOnce({ ...report, warnings: ["提示"] });
      await act(() => store.getState().refreshExternalImport());
      expect(radio(mode).checked).toBe(true);
      expect(panel.getByRole<HTMLInputElement>("searchbox").value).toBe("杭州");
      read.mockResolvedValueOnce({ ...report, digest: "updated" });
      await act(() => store.getState().refreshExternalImport());
      expect(radio("Append").checked).toBe(true);
      expect(button("Import new copies").disabled).toBe(false);
      expect(read).toHaveBeenCalledTimes(3);
    } finally { store.getState().destroy(); }
  });

  it.each(["zh-CN", "en"])("describes the chosen notebook for " + mode + " in %s and sends it only on confirmation", async locale => {
    const previous = getLocale();
    setLocale(locale);
    const { store, button, select, radio, read, file } = await review();
    try {
      select("b");
      fireEvent.click(radio(mode));
      const submit = button(mode === "Merge" ? "Confirm merge" : "Confirm overwrite");
      const explanation = document.getElementById(submit.getAttribute("aria-describedby") ?? "");
      expect(explanation?.textContent).toContain(autumn);
      expect(explanation?.textContent).not.toContain(spring);
      expect(explanation?.textContent).toContain(t("Destination notebook"));
      expect(read).toHaveBeenCalledTimes(1);
      fireEvent.click(submit);
      await waitFor(() => expect(read).toHaveBeenLastCalledWith("programming", "library-preview", file, "first", "b", mode.toLowerCase()));
    } finally { store.getState().destroy(); setLocale(previous); }
  });
}

it("does not revive an earlier overwrite after an older host temporarily omits update support", async () => {
  const { store, select, radio, read, panel } = await review();
  try {
    select("a");
    fireEvent.click(radio("Overwrite"));
    read.mockResolvedValueOnce({ ...single(), updates: undefined });
    await act(() => store.getState().refreshExternalImport());
    expect(panel.queryByRole("radio")).toBeNull();
    await act(() => store.getState().refreshExternalImport());
    expect(radio("Append").checked).toBe(true);
    expect(panel.getByRole<HTMLSelectElement>("combobox").value).toBe("a");
    expect(read).toHaveBeenCalledTimes(3);
  } finally { store.getState().destroy(); }
});

it("keeps a missing or ambiguous target blocked until a safe choice is made", async () => {
  const { store, select, radio, read, panel, button } = await review();
  try {
    select("b");
    fireEvent.click(radio("Overwrite"));
    read.mockResolvedValueOnce({ ...single(), digest: "missing", targetNotebooks: [
      { id: "a", title: spring, risk: { sameTitle: 2, sameContent: 0 } },
    ] });
    await act(() => store.getState().refreshExternalImport());
    expect(panel.getByRole("alert").textContent).toBe(t("The import destination is no longer available"));
    expect(button("Import the selected notes").disabled).toBe(true);
    select("a");
    expect(radio("Append").checked).toBe(true);
    fireEvent.click(radio("Overwrite"));
    expect(button("Confirm overwrite").disabled).toBe(true);
    expect(panel.getByRole("alert")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    expect(read).toHaveBeenCalledTimes(2);
  } finally { store.getState().destroy(); }
});
