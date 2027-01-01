import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NotesContent } from "../src/NotesApp";
import type { Note } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const scope = ["programming", "link-completion"] as const;
async function setup(extraTitle = "早班|会议", copies = 0, checkpoint = (n: number) => "检查点 " + String(n).padStart(2, "0")) {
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
  const many: Note[] = [];
  for (let n = 1; n <= copies; n++) many.push(await add(local, "夜巡记录", checkpoint(n)));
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
  const follow = async (target: Note, label = target.title) => {
    await act(async () => {
      await store.getState().saveEditor();
      store.getState().setPreview(true);
    });
    const link = view.getByRole("link", { name: label });
    expect(link.getAttribute("href")).toBe("zicode-note://" + target.notebookId + "/" + target.id);
    fireEvent.click(link);
    await waitFor(() => expect(store.getState().selectedNote?.id).toBe(target.id));
  };
  return { view, store, editor, type, key, choices, follow, east, west, other, special, same, many };
}

it.each([
  ["]]，出发。", "[[早班]]", "，出发。"],
  ["|南门|入口]][[下一站]]", "[[早班|南门|入口]]", "[[下一站]]"],
  ["| 旧称 ]]。", "[[早班| 旧称 ]]", "。"],
  ["后文]]", "[[早班]]", "后文]]"],
  ["|未完\n下一行]]", "[[早班]]", "|未完\n下一行]]"],
  ["|见[[另一站]]", "[[早班]]", "|见[[另一站]]"],
])("consumes only a complete link suffix next to the cursor in %j", async (after, link, rest) => {
  const { store, type, key, editor } = await setup();
  try {
    type("🚉 见[[早", after);
    key("Enter");
    const before = "🚉 见" + link;
    expect(editor.value).toBe(before + rest);
    await waitFor(() => expect(editor.selectionStart).toBe(before.length));
    expect(editor.selectionEnd).toBe(before.length);
  } finally {
    store.getState().destroy();
  }
});

it("advances past an unchanged completion without inserting another closing pair", async () => {
  const { store, type, key, editor } = await setup();
  try {
    type("见[[早班", "]]。");
    key("Tab");
    expect(editor.value).toBe("见[[早班]]。");
    await waitFor(() => expect(editor.selectionStart).toBe("见[[早班]]".length));
  } finally {
    store.getState().destroy();
  }
});

it.each(["duplicate", "special"])("preserves a link alias and the exact %s destination", async kind => {
  const { store, type, key, view, editor, follow, west, special, choices } = await setup();
  try {
    const target = kind === "duplicate" ? west : special;
    type(kind === "duplicate" ? "见[[集合" : "见[[早", "|集合点]]，带票。");
    if (kind === "duplicate") {
      const i = choices().findIndex(row => row.textContent?.includes(west.content));
      expect(i).toBeGreaterThanOrEqual(0);
      for (let n = 0; n < i; n++) key("ArrowDown");
      key("Tab");
    } else fireEvent.click(view.getByRole("option", { name: special.title }));
    const before = "见[集合点](zicode-note://" + target.notebookId + "/" + target.id + ")";
    expect(editor.value).toBe(before + "，带票。");
    await waitFor(() => expect(editor.selectionStart).toBe(before.length));
    await follow(target, "集合点");
  } finally {
    store.getState().destroy();
  }
});

it.each(["Enter", "Tab", "click"])("reaches a later page of same-title links with %s", async action => {
  const { view, type, key, editor, choices, many, follow, store } = await setup(undefined, 17);
  try {
    type("见[[夜巡记录", "，带灯。");
    expect(choices()).toHaveLength(8);
    const active = () => within(view.getByRole("listbox")).getByRole("option", { selected: true });
    if (action === "click") {
      expect(fireEvent.mouseDown(view.getByRole("button", { name: "下一页" }))).toBe(false);
      fireEvent.click(view.getByRole("button", { name: "下一页" }));
    } else if (action === "Enter") {
      for (let i = 0; i < 8; i++) key("ArrowDown");
    } else {
      key("PageDown");
    }
    expect(active().getAttribute("aria-posinset")).toBe("9");
    expect(active().getAttribute("aria-setsize")).toBe("17");
    expect(editor.getAttribute("aria-activedescendant")).toBe(active().id);
    expect(document.activeElement).toBe(editor);
    const row = action === "click" ? choices()[4] : active();
    const selected = many.find(note => row.textContent?.includes(note.content))!;
    expect(selected).toBeTruthy();
    if (action === "click") {
      expect(fireEvent.mouseDown(row)).toBe(false);
      fireEvent.click(row);
    }
    else key(action);
    expect(editor.value).toBe("见[夜巡记录](zicode-note://" + selected.notebookId + "/" + selected.id + ")，带灯。");
    await waitFor(() => expect(editor.selectionStart).toBe(editor.value.length - 4));
    await follow(selected);
  } finally {
    store.getState().destroy();
  }
});

it.each(["Enter", "Tab", "click"])("shows code in same-title previews before choosing by %s", async action => {
  const tick = "\x60";
  const fence = tick.repeat(3);
  const examples = [
    fence + "text\ngate_west_02\n" + fence + "\n凭票进站",
    "换乘 " + tick + "line_a_01" + tick + " 进站",
    "换乘 " + tick + "linea01" + tick + " 进站",
    "换乘 line_b_03 进站",
    "~~~js\n**raw** + _raw_\n~~~",
    "- **请到** [站台](https://example.invalid/line) 等候",
    "<img src=x onerror=alert(1)>",
    "🚉".repeat(23) + "👋🏾等候",
  ];
  const { store, choices, type, key, follow, many, editor } = await setup(undefined, examples.length, n => examples[n - 1]);
  try {
    type("去[[夜巡", "|入口]]。");
    const rows = choices();
    const labels = rows.map(row => row.querySelector("small")?.textContent);
    for (const snippet of ["gate_west_02 凭票进站", "换乘 line_a_01 进站", "换乘 linea01 进站", "换乘 line_b_03 进站",
        "**raw** + _raw_", "请到 站台 等候", "🚉".repeat(23) + "…"]) {
      expect(labels.filter(label => label?.includes(snippet))).toHaveLength(1);
    }
    expect(labels.join(" ")).not.toMatch(/https:|�|👋/);
    expect(rows.some(row => row.querySelector("img, a"))).toBe(false);
    const index = labels.findIndex(label => label?.includes("gate_west_02"));
    if (action === "click") fireEvent.click(rows[index]);
    else {
      for (let i = 0; i < index; i++) key("ArrowDown");
      key(action);
    }
    expect(editor.value).toMatch(/^去\[入口\]\(zicode-note:.*\)。$/);
    await follow(many[0], "入口");
  } finally {
    store.getState().destroy();
  }
});

it("distinguishes matching descriptions split across pages using positions in the current results", async () => {
  const text = "同一份行前提醒";
  const { type, choices, store, key, editor, follow, many } = await setup(undefined, 11, n =>
    n === 11 || n === 3 ? text : "路线 " + n);
  try {
    type("查阅[[夜巡");
    const firstPage = choices();
    expect(firstPage).toHaveLength(8);
    expect(firstPage[0].textContent).toContain(text + " · #1");
    key("PageDown");
    const secondPage = choices();
    expect(secondPage).toHaveLength(3);
    expect(secondPage[0].textContent).toContain(text + " · #9");
    expect(secondPage[0].getAttribute("aria-posinset")).toBe("9");
    expect(editor.getAttribute("aria-activedescendant")).toBe(secondPage[0].id);
    expect(document.activeElement).toBe(editor);
    key("PageUp");
    expect(choices()[0].textContent).toBe(firstPage[0].textContent);
    key("PageDown");
    key("Tab");
    await follow(many[2]);
  } finally {
    store.getState().destroy();
  }
});

it("wraps over every result and resets the page on a new query or dismissal", async () => {
  const { view, type, key, choices, editor, store } = await setup(undefined, 17);
  try {
    type("[[夜巡");
    const position = () => within(view.getByRole("listbox")).getByRole("option", { selected: true }).getAttribute("aria-posinset");
    key("ArrowUp");
    expect(position()).toBe("17");
    expect(choices()).toHaveLength(1);
    expect(view.getByRole("button", { name: "下一页" }).hasAttribute("disabled")).toBe(true);
    key("ArrowDown");
    expect(position()).toBe("1");
    key("PageDown");
    key("PageDown");
    expect(position()).toBe("17");
    fireEvent.click(view.getByRole("button", { name: "上一页" }));
    expect(position()).toBe("9");
    key("PageUp");
    expect(position()).toBe("1");
    key("PageDown");
    type("[[早班");
    expect(view.queryByRole("button", { name: "下一页" })).toBeNull();
    expect(choices()[0].getAttribute("aria-selected")).toBe("true");
    type("[[夜巡");
    key("PageDown");
    key("Escape");
    expect(view.queryByRole("listbox")).toBeNull();
    expect(editor.value).toBe("[[夜巡");
    type("[[夜巡记录");
    expect(position()).toBe("1");
  } finally {
    store.getState().destroy();
  }
});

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
