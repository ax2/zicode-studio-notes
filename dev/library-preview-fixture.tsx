import { fireEvent, render, within } from "@testing-library/react";
import { expect, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesImportPreview } from "../src/NotesImportPreview";
import { NoteTransferActions } from "../src/NoteTransferActions";
import { createNotesStore, type ExternalNotesPreview } from "../src/notesStore";
import { createGateway } from "./gateway";

export function sample(): ExternalNotesPreview {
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

export async function setup(report = sample()) {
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
