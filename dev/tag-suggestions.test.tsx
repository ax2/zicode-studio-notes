import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NotesContent } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const target = { sceneId: "programming", workspaceId: "tag-suggestions" };
const labels = ["#星空", "星空", "#晚霞", "深蓝,夜色", "##冬季"];

async function fixture(tags: string[] = []) {
  const gateway = createGateway(false);
  const { sceneId, workspaceId } = target;
  const list = async (tag?: string) => (await gateway.list(sceneId, workspaceId, { tag })).snapshot!.notes;
  const notebook = (await list())[0].notebookId;
  const create = (title: string, tags: string[]) => gateway.create(sceneId, workspaceId, notebook, {
    title, tags, content: "夜空里的星座",
  });
  const { note: source } = await create("旧记录", labels);
  const { note: destination } = await create("观察日志", tags);
  const store = createNotesStore({
    gateway, getTarget: () => target, isolated: true,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(destination);
  const view = render(<NotesContent store={store} />);
  const input = view.container.querySelector<HTMLInputElement>(".notes-tag-input")!;
  const type = (value: string) => {
    input.focus();
    fireEvent.change(input, { target: { value } });
  };
  const pick = (name: string) => {
    const option = Array.from(view.container.querySelectorAll(".notes-tag-suggestion"))
      .find(node => node.lastElementChild?.textContent === name);
    expect(option).toBeTruthy();
    fireEvent.pointerDown(option!);
    fireEvent.click(option!);
  };
  const key = (key: string) => fireEvent.keyDown(input, { key });
  return { store, view, input, source, destination, list, type, pick, key };
}

it("uses the exact clicked label, distinct from similar literal text and manual # syntax", async () => {
  const { store, source, destination, list, type, pick, key } = await fixture();
  try {
    type("星空");
    pick("#星空");
    expect(store.getState().draftTags).toEqual(["#星空"]);
    type("#星空");
    key("Enter");
    type("夜色");
    pick("深蓝,夜色");
    type("星空");
    key("Enter");
    expect(store.getState().draftTags).toEqual(["#星空", "星空", "深蓝,夜色"]);
    await act(() => store.getState().saveEditor());
    expect((await list("#星空")).map(n => n.id)).toEqual([destination.id, source.id]);
    expect((await list("深蓝,夜色")).map(n => n.id)).toEqual([destination.id, source.id]);
    await act(async () => { await store.getState().selectNote(source); });
    expect(store.getState().draftTags).toEqual(labels);
    await act(async () => { await store.getState().selectNote(destination); });
    expect(store.getState().draftTags).toEqual(["#星空", "星空", "深蓝,夜色"]);
  } finally { store.getState().destroy(); }
});

it("uses the highlighted suggestion literally on keyboard confirmation", async () => {
  const { store, type, key, input } = await fixture();
  try {
    for (const [fragment, label] of [["晚", "#晚霞"], ["冬", "##冬季"]]) {
      type(fragment);
      key("ArrowDown");
      const option = document.getElementById(input.getAttribute("aria-activedescendant")!);
      expect(option?.lastElementChild?.textContent).toBe(label);
      key("Enter");
      expect(store.getState().draftTags).toContain(label);
      expect(input.value).toBe("");
    }
    type("#晴空");
    key(",");
    expect(store.getState().draftTags).toEqual(["#晚霞", "##冬季", "晴空"]);
  } finally { store.getState().destroy(); }
});

it("keeps the exact choice while the user makes room for it", async () => {
  const { store, view, pick, key, input } = await fixture(Array.from({ length: 20 }, (_, i) => "标签" + i));
  try {
    fireEvent.focus(input);
    pick("#星空");
    expect(input.value).toBe("#星空");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(view.container.querySelector('[data-tag-chip="标签5"] button')!);
    key("Enter");
    await waitFor(() => expect(store.getState().draftTags).toContain("#星空"));
    expect(store.getState().draftTags).toHaveLength(20);
  } finally { store.getState().destroy(); }
});
