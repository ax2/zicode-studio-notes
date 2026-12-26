import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NotesContent } from "../src/NotesApp";
import type { Note } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const scope = ["programming", "link-completion"] as const;
async function setup(extraTitle = "早班|会议") {
  const gateway = createGateway(false);
  const createBook = async (title: string, parentId?: string) =>
    (await gateway.createNotebook(...scope, { title, parentId })).notebook.id;
  const local = await createBook("日常");
  const away = await createBook("车站", await createBook("旅行"));
  const add = async (book: string, title: string, content: string) =>
    (await gateway.create(...scope, book, { title, content })).note;
  const east = await add(local, "集合地点", "东门见");
  const west = await add(local, "集合地点", "西门见");
  const other = await add(away, "集合地点", "候车室");
  const special = await add(away, extraTitle, "北门出发");
  await add(local, "早班", "南门出发");
  const same = await add(away, "安排", "明天");
  const source = await add(local, "安排", "今天");
  const store = createNotesStore({
    gateway, isolated: true, getTarget: () => ({ sceneId: scope[0], workspaceId: scope[1] }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(source);
  store.getState().setPreview(false);
  const view = render(<NotesContent store={store} />);
  const editor = view.container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
  const type = (text: string, after = "") => {
    editor.focus();
    fireEvent.change(editor, { target: { value: text + after, selectionStart: text.length, selectionEnd: text.length } });
  };
  const key = (key: string) => fireEvent.keyDown(editor, { key });
  const choices = () => within(view.getByRole("listbox")).getAllByRole("option");
  const follow = async (target: Note) => {
    await act(async () => {
      await store.getState().saveEditor();
      store.getState().setPreview(true);
    });
    const link = view.getByRole("link", { name: target.title });
    expect(link.getAttribute("href")).toBe("zicode-note://" + target.notebookId + "/" + target.id);
    fireEvent.click(link);
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(target.id));
  };
  return { view, store, editor, type, key, choices, follow, east, west, other, special, same };
}

it.each(["Enter", "Tab", "click"])("keeps the identity of a duplicate candidate chosen by %s", async action => {
  const { store, editor, type, key, choices, follow, east, west, other } = await setup();
  try {
    await act(async () => {
      store.setState({ query: "西门" });
      await store.getState().load();
    });
    type("在[[集合", "等你");
    const rows = choices();
    expect(rows).toHaveLength(3);
    const detail = rows.map(row => row.textContent);
    expect(detail).toEqual(expect.arrayContaining([
      expect.stringMatching(/日常.*东门见/), expect.stringMatching(/日常.*西门见/), expect.stringMatching(/旅行 \/ 车站/),
    ]));
    const chosen = action === "Enter" ? other : action === "Tab" ? east : west;
    const index = detail.findIndex(text => text?.includes(chosen.content));
    expect(index).toBeGreaterThanOrEqual(0);
    if (action === "click") fireEvent.click(rows[index]);
    else {
      for (let i = 0; i < index; i++) key("ArrowDown");
      key(action);
    }
    expect(editor.value).toBe("在[集合地点](zicode-note://" + chosen.notebookId + "/" + chosen.id + ")等你");
    await waitFor(() => expect(editor.selectionStart).toBe(editor.value.length - 2));
    expect(editor.selectionEnd).toBe(editor.selectionStart);
    await follow(chosen);
  } finally {
    store.getState().destroy();
  }
});

it.each(["早班|会议", "早班 [东] (1)", "早班 \\ **重要**", "早班 \x60早\x60 &amp; _车次_", "早班 https://example.invalid"])(
  "inserts a literal label and a stable ID when the selected title is %s", async title => {
    const { store, type, follow, special } = await setup(title);
    try {
      type("提示 [[早班");
      fireEvent.click(within(document.body).getByRole("option", { name: title }));
      await follow(special);
    } finally {
      store.getState().destroy();
    }
  },
);

it("includes the current title when checking uniqueness but never suggests the open note itself", async () => {
  const { store, type, choices, key, follow, same } = await setup();
  try {
    type("[[安排");
    expect(choices()).toHaveLength(1);
    key("Tab");
    await follow(same);
  } finally {
    store.getState().destroy();
  }
});

it("keeps ordinary titles readable and waits for the IME to finish", async () => {
  const { store, view, type, editor, key } = await setup();
  try {
    fireEvent.compositionStart(editor);
    type("今天 [[早");
    key("Enter");
    expect(view.queryByRole("listbox")).toBeNull();
    expect(editor.value).toBe("今天 [[早");
    fireEvent.compositionEnd(editor);
    fireEvent.click(view.getByRole("option", { name: "早班" }));
    expect(editor.value).toBe("今天 [[早班]]");
  } finally {
    store.getState().destroy();
  }
});

it("accounts for an unsaved rename that would make an otherwise unique target ambiguous", async () => {
  const { store, view, type, key, editor } = await setup();
  try {
    const title = view.container.querySelector<HTMLInputElement>(".notes-title-input")!;
    fireEvent.change(title, { target: { value: "早班" } });
    type("[[早班");
    key("Enter");
    expect(editor.value).toContain("[早班](zicode-note://");
    await act(async () => {
      await store.getState().saveEditor();
      store.getState().setPreview(true);
    });
    fireEvent.click(view.getByRole("link", { name: "早班" }));
    await waitFor(() => expect(store.getState().selectedNote?.content).toBe("南门出发"));
  } finally {
    store.getState().destroy();
  }
});
