import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setupNotesApp } from "../src";
import { createGateway } from "./gateway";

const target = { sceneId: "programming", workspaceId: "tag-input" };

async function openEditor() {
  const gateway = createGateway(false);
  const list = async () => (await gateway.list(target.sceneId, target.workspaceId, {})).snapshot!.notes;
  const original = (await list())[0];
  const get = async () => (await gateway.get(target.sceneId, target.workspaceId, original.notebookId, original.id)).note;
  const active = document.body.dataset.activePlugin;
  const mount = document.createElement("div");
  document.body.dataset.activePlugin = "com.zicode.notes";
  document.body.append(mount);
  const save = vi.spyOn(gateway, "save");
  const create = vi.spyOn(gateway, "create");
  const notify = vi.fn();
  const app = setupNotesApp({
    gateway, isolated: true, getTarget: () => target, notify,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  })!;
  const dispose = () => {
    app.destroy();
    mount.remove();
    if (active === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = active;
  };
  const field = () => mount.querySelector<HTMLInputElement>(".notes-tag-input")!;
  const chips = () => Array.from(mount.querySelectorAll<HTMLElement>(".notes-tag-chip"), node => node.dataset.tagChip);
  const type = (value: string) => {
    field().focus();
    fireEvent.change(field(), { target: { value } });
  };
  const key = (key: string, ctrlKey = false) => fireEvent.keyDown(field(), { key, ctrlKey });
  try {
    app.renderContent(mount);
    await waitFor(() => expect(mount.querySelector(".notes-main")).toBeTruthy());
    await app.openNote(original.notebookId, original.id);
    await waitFor(() => expect(field()).toBeTruthy());
  } catch (error) { dispose(); throw error; }
  return { app, gateway, mount, get, list, save, create, field, chips, type, key, notify, dispose };
}

afterEach(() => { vi.restoreAllMocks(); });

it.each(["s", "n", "d"])("commits a typed tag to its owner before Ctrl+%s", async command => {
  const f = await openEditor();
  try {
    const before = await f.get();
    f.type("#清晨");
    f.key(command, true);
    await waitFor(() => expect(f.save).toHaveBeenCalledOnce());
    await waitFor(async () => expect((await f.get()).tags).toEqual(["示例", "清晨"]));
    expect((await f.get()).content).toBe(before.content);
    if (command !== "s") {
      await waitFor(() => expect(f.create).toHaveBeenCalledOnce());
      await waitFor(async () => expect((await f.list()).length).toBe(2));
      const [added] = await f.list();
      expect(added.id).not.toBe(before.id);
      expect(added.tags).toEqual(command === "n" ? [] : ["示例", "清晨"]);
    } else expect(f.create).not.toHaveBeenCalled();
    await waitFor(() => expect(f.field()?.value).toBe(""));
    expect(f.mount.querySelectorAll(".notes-tag-input")).toHaveLength(1);
    expect(f.chips()).toEqual(command === "n" ? [] : ["示例", "清晨"]);
  } finally { f.dispose(); }
});

it("enables the save button for a tag alone, even before the input blurs", async () => {
  const f = await openEditor();
  try {
    f.type("下午");
    const button = document.querySelector<HTMLButtonElement>(".notes-save")!;
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(document.querySelector(".notes-save-state")?.getAttribute("data-save-state")).toBe("dirty");
    fireEvent.click(button);
    await waitFor(async () => expect((await f.get()).tags).toEqual(["示例", "下午"]));
    expect(f.save).toHaveBeenCalledOnce();
  } finally { f.dispose(); }
});

it("cancels an unconfirmed tag with Escape while keeping normal blur and separators", async () => {
  const f = await openEditor();
  try {
    f.type("取消的标签");
    f.key("Escape");
    f.field().blur();
    expect(f.field().value).toBe("");
    expect(f.chips()).toEqual(["示例"]);
    expect(f.mount.querySelector('[role="listbox"].notes-tag-suggestions')).toBeNull();
    for (const [name, key] of [["#春天", "Enter"], ["晴朗", ","], ["晴朗", "Enter"]]) {
      f.type(name);
      f.key(key);
      expect(f.field().value).toBe("");
    }
    f.type("下午");
    fireEvent.blur(f.field());
    expect(f.chips()).toEqual(["示例", "春天", "晴朗", "下午"]);
    f.key("s", true);
    await waitFor(async () => expect((await f.get()).tags).toEqual(f.chips()));
  } finally { f.dispose(); }
});

it("waits for IME confirmation and preserves the tag if saving fails", async () => {
  const f = await openEditor();
  try {
    const original = await f.get();
    f.field().focus();
    fireEvent.compositionStart(f.field());
    f.type("chun");
    f.key("s", true);
    f.key("n", true);
    f.key("Escape");
    expect(f.field().value).toBe("chun");
    expect(f.save).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.chips()).toEqual(["示例"]);
    f.type("春");
    fireEvent.compositionEnd(f.field());
    f.save.mockRejectedValueOnce(new Error("Save unavailable"));
    f.key("n", true);
    await waitFor(() => expect(f.mount.textContent).toContain("Save unavailable"));
    expect(await f.get()).toEqual(original);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.chips()).toEqual(["示例", "春"]);
    f.key("s", true);
    await waitFor(async () => expect((await f.get()).tags).toEqual(["示例", "春"]));
  } finally { f.dispose(); }
});

it("retains an overlong tag for correction through save, blur and navigation", async () => {
  const f = await openEditor();
  try {
    const original = await f.get();
    const over = "🌷".repeat(64) + "尾";
    f.type(over);
    expect(f.field().getAttribute("aria-invalid")).toBe("true");
    const hint = f.field().getAttribute("aria-describedby");
    expect(document.getElementById(hint!)?.textContent).toContain("64");
    f.key("Enter");
    fireEvent.blur(f.field());
    expect(f.chips()).toEqual(["示例"]);
    expect(f.field().value).toBe(over);
    f.key("s", true);
    f.key("n", true);
    f.key("d", true);
    expect(await f.app.canDeactivate()).toBe(false);
    expect(f.save).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(await f.get()).toEqual(original);
    f.type("🌷".repeat(64));
    expect(f.field().hasAttribute("aria-invalid")).toBe(false);
    f.key("s", true);
    await waitFor(async () => expect((await f.get()).tags).toEqual(["示例", "🌷".repeat(64)]));
    expect(await f.app.canDeactivate()).toBe(true);
  } finally { f.dispose(); }
});

it("keeps the invalid field when a previously requested note arrives", async () => {
  const f = await openEditor();
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  try {
    const before = await f.get();
    const { sceneId, workspaceId } = target;
    const { note } = await f.gateway.create(sceneId, workspaceId, before.notebookId, {
      title: "另一本", content: "相邻的笔记", tags: [],
    });
    const get = f.gateway.get.bind(f.gateway);
    const delayed = vi.spyOn(f.gateway, "get").mockImplementationOnce(async (...args) => {
      await paused;
      return get(...args);
    });
    const opening = f.app.openNote(note.notebookId, note.id);
    await waitFor(() => expect(delayed).toHaveBeenCalledOnce());
    f.type("新".repeat(65));
    resume();
    await opening;
    expect(f.field().value).toBe("新".repeat(65));
    expect(f.mount.querySelector<HTMLInputElement>(".notes-title-input")?.value).toBe(before.title);
    expect(f.save).not.toHaveBeenCalled();
  } finally { resume(); f.dispose(); }
});

it("accepts tag 20, rejects 21, and allows an existing tag or a removal", async () => {
  const f = await openEditor();
  try {
    for (let i = 2; i <= 20; i++) {
      f.type("植物" + i);
      f.key("Enter");
    }
    expect(f.chips()).toHaveLength(20);
    f.type("植物20");
    f.key("Enter");
    expect(f.field().value).toBe("");
    expect(f.chips()).toHaveLength(20);
    f.type("松树");
    f.key(",");
    expect(f.field().value).toBe("松树");
    expect(f.chips()).toHaveLength(20);
    expect(f.mount.querySelector("[role=alert]")?.textContent).toContain("20");
    f.key("s", true);
    expect(f.save).not.toHaveBeenCalled();
    fireEvent.click(f.mount.querySelector('[data-tag-chip="植物2"] button')!);
    expect(f.field().hasAttribute("aria-invalid")).toBe(false);
    f.key("s", true);
    await waitFor(async () => expect((await f.get()).tags).toContain("松树"));
    expect((await f.get()).tags).toHaveLength(20);
    expect((await f.get()).tags).not.toContain("植物2");
  } finally { f.dispose(); }
});

it("prevents invalid tag lists from bypassing the form in the development gateway", async () => {
  const f = await openEditor();
  try {
    const original = await f.get();
    const { sceneId, workspaceId } = target;
    const tags = Array.from({ length: 21 }, (_, index) => "花" + index);
    await expect(f.gateway.save(sceneId, workspaceId, { ...original, tags })).rejects.toThrow("20");
    await expect(f.gateway.create(sceneId, workspaceId, original.notebookId, {
      title: "无效标签", content: "正文", tags: ["🌻".repeat(65)],
    })).rejects.toThrow("64");
    expect(await f.get()).toEqual(original);
    expect(await f.list()).toHaveLength(1);
  } finally { f.dispose(); }
});
