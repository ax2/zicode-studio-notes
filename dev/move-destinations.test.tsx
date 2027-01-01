import { t } from "@zicode/studio-sdk";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NotesNav } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const target = { sceneId: "programming", workspaceId: "move-destinations" };
const scope = [target.sceneId, target.workspaceId] as const;

async function fixture() {
  const gateway = createGateway(false);
  const book = async (title: string, parentId?: string) =>
    (await gateway.createNotebook(...scope, { title, parentId })).notebook.id;
  const root = await book("旅行手册");
  const suzhou = await book("苏州", root);
  const hangzhou = await book("杭州", root);
  const first = await book("散步", suzhou);
  const second = await book("散步", suzhou);
  await book("散步 (2)", suzhou);
  const westLake = await book("散步", hangzhou);
  const { note } = await gateway.create(...scope, first, { title: "清单", content: "带上地图" });
  const { note: other } = await gateway.create(...scope, first, { title: "车票", content: "08:30" });
  const { note: existing } = await gateway.create(...scope, westLake, { title: "清单", content: "原文" });
  const store = createNotesStore({ gateway, getTarget: () => target, isolated: true });
  await store.getState().load();
  await store.getState().selectNote(note);
  const view = render(<NotesNav store={store} />);
  const row = view.container.querySelector<HTMLElement>(".notes-tree-note.active")!;
  const checkMove = (id: string) => waitFor(async () => {
    const saved = (await gateway.get(...scope, id, note.id)).note;
    expect(saved).toMatchObject({ notebookId: id, title: "清单", content: "带上地图" });
  });
  return { store, view, row, second, westLake, checkMove, gateway, first, note, other, existing };
}

const suzhouPath = "旅行手册 / 苏州 / 散步";
const hangzhouPath = "旅行手册 / 杭州 / 散步";

it("omits the current notebook without renumbering its namesakes in the single-note picker", async () => {
  const { store, view, row, second, checkMove } = await fixture();
  try {
    fireEvent.click(within(row).getByRole("button", { name: t("Manage note") }));
    fireEvent.click(view.getByRole("menuitem", { name: t("Move to notebook") }));
    const picker = within(view.getByRole("dialog", { name: t("Move to notebook") }));
    expect(picker.getAllByRole("button").map(button => button.title)).toEqual([
      "示例笔记本", "旅行手册", "旅行手册 / 苏州", "旅行手册 / 杭州",
      suzhouPath + " (3)", suzhouPath + " (2)", hangzhouPath,
    ]);
    fireEvent.click(picker.getByRole("button", { name: suzhouPath + " (3)" }));
    await checkMove(second);
  } finally { store.getState().destroy(); }
});

it("keeps all paths in the batch picker and moves by the selected notebook id", async () => {
  const { store, view, row, westLake, checkMove, gateway, first, note, other, existing } = await fixture();
  try {
    fireEvent.click(view.container.querySelector(".notes-select-mode")!);
    fireEvent.click(row);
    fireEvent.click(view.getByText("车票").closest(".notes-tree-note")!);
    const move = () => view.getByRole("button", { name: t("Move to…") });
    fireEvent.click(move());
    const firstButton = view.container.querySelector(".notes-batch-move-item")!;
    expect(document.activeElement).toBe(firstButton);
    fireEvent.keyDown(firstButton, { key: "Escape" });
    expect(document.activeElement).toBe(move());
    expect((await gateway.get(...scope, first, note.id)).note).toEqual(note);
    fireEvent.click(move());
    const group = view.getByRole("group", { name: t("Move to notebook") });
    expect(group).toBeInstanceOf(HTMLFieldSetElement);
    const picker = within(group);
    for (const name of [suzhouPath, suzhouPath + " (3)", suzhouPath + " (2)", hangzhouPath]) {
      expect(picker.getByRole("button", { name }).title).toBe(name);
    }
    fireEvent.click(picker.getByRole("button", { name: hangzhouPath }));
    await checkMove(westLake);
    await waitFor(async () => {
      expect((await gateway.get(...scope, first, other.id)).note).toMatchObject({ notebookId: westLake, content: "08:30" });
    });
    expect((await gateway.get(...scope, westLake, existing.id)).note).toEqual(existing);
  } finally { store.getState().destroy(); }
});
