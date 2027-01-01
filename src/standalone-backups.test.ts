import { t } from "@zicode/studio-sdk";
import { expect, it, vi } from "vitest";
import { createNoteTransfers } from "./note-transfer";
import type { NotesGatewayLike } from "./notesStore";

vi.mock("./standalone-build", () => ({ standaloneBuild: true }));

it("keeps desktop backups out of standalone transfers without opening files", async () => {
  const notify = vi.fn();
  const unsupported = vi.fn((): never => { throw new Error("desktop access"); });
  const transfers = createNoteTransfers({
    get: unsupported, set: unsupported, gateway: {} as NotesGatewayLike,
    capture: unsupported, localize: unsupported, chooseFile: unsupported,
    chooseFolder: unsupported, downloadFile: unsupported, notify,
  });
  for (const key of ["importBackup", "importAllBackup", "exportBackup", "exportAllBackup"] as const) {
    await transfers[key]();
    expect(notify).toHaveBeenCalledWith(t("Full backup and restore require Studio Desktop. You can still export Markdown."));
  }
  expect(notify).toHaveBeenCalledTimes(4);
  expect(unsupported).not.toHaveBeenCalled();
});
