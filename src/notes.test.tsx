import { referenceKey } from "./shortcut-repository";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { notifyNotesSyncLocalChange } from "@zicode/studio-sdk";
import { setupNotesApp } from "./index";
import {
  markUnresolvedWikilinks,
  NotesContent,
  NotesNav,
  wikilinkMarkdown,
} from "./NotesApp";
import type { Note, NotesSnapshot } from "./notesLogic";
import {
  allTagSuggestions,
  buildChildrenByParent,
  buildHeadingOutline,
  conversationNoteTitle,
  estimateReadingMinutes,
  findActiveOutlineId,
  formatDate,
  formatRelativeTime,
  highlightSegments,
  noteFrontmatter,
  parseTags,
  safeFileName,
  sortNotesByRelevance,
  stripMarkdown,
  tagIcon,
} from "./notesLogic";
import {
  createNotesStore as createRealNotesStore,
  localizeNotesHostError,
  type NotesGatewayLike,
} from "./notesStore";

const testStores = new Set<ReturnType<typeof createRealNotesStore>>();
function createNotesStore(options: Parameters<typeof createRealNotesStore>[0]) {
  const store = createRealNotesStore(options);
  testStores.add(store);
  return store;
}

// jsdom has no PointerEvent yet; the notes tree drag is pointer-driven, so
// provide a minimal MouseEvent subclass with the pointer fields the handlers
// read. Kept local to this test file.
if (typeof PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "";
      this.isPrimary = init.isPrimary ?? false;
    }
  }
  const polyfill = PointerEventPolyfill as unknown as typeof PointerEvent;
  (globalThis as unknown as Record<string, unknown>).PointerEvent = polyfill;
  (window as unknown as Record<string, unknown>).PointerEvent = polyfill;
}

const NOTE: Note = {
  id: "note-1",
  notebookId: "book-1",
  title: "Roadmap",
  content: "# Plan\n\nSafe content",
  tags: ["plugin"],
  createdAt: "2026-07-31T08:00:00Z",
  updatedAt: "2026-07-31T08:00:00Z",
};

const SNAPSHOT: NotesSnapshot = {
  notebooks: [
    { id: "book-1", title: "Projects", icon: "🚀", noteCount: 1 },
    { id: "book-2", title: "Journal", parentId: "book-1" },
  ],
  notes: [{ id: "note-1", notebookId: "book-1", title: "Roadmap", updatedAt: "2026-07-31T08:00:00Z" }],
  tags: ["plugin", "idea"],
};

function gatewayStub(overrides: Partial<NotesGatewayLike> = {}): NotesGatewayLike {
  return {
    list: vi.fn(async () => ({ snapshot: SNAPSHOT })),
    get: vi.fn(async () => ({ note: NOTE })),
    knowledge: vi.fn(async () => ({ snapshot: { links: [] } })),
    createNotebook: vi.fn(async () => ({ notebook: { id: "book-9", title: "New" } })),
    updateNotebook: vi.fn(async () => ({})),
    deleteNotebook: vi.fn(async () => ({})),
    create: vi.fn(async () => ({ note: { ...NOTE, id: "note-9", title: "Untitled note" } })),
    save: vi.fn(async (_scene: string, _workspace: string, input: Note) => ({ note: { ...input, title: "Updated" } })),
    delete: vi.fn(async () => ({})),
    moveNote: vi.fn(async () => ({})),
    capture: vi.fn(async () => ({ note: NOTE })),
    capturePreview: vi.fn(async () => ({
      title: "Example",
      markdown: "# Example",
      finalUrl: "https://example.com/",
      duplicate: false,
    })),
    summarize: vi.fn(async () => ({
      summary: "摘要内容",
      model: "deepseek-v4-flash",
      charCount: 4,
    })),
    uploadAttachment: vi.fn(async () => ({ attachment: { markdown: "![img](/attachments/x)" } })),
    attachmentUrl: vi.fn(() => "/api/attachments/x"),
    importMarkdown: vi.fn(async () => ({ note: NOTE })),
    exportBackup: vi.fn(async () => ({ backup: {} })),
    exportAllBackup: vi.fn(async () => ({ backup: { notebooks: [] } })),
    importBackup: vi.fn(async () => ({ notebook: { id: "book-9", title: "Imported" } })),
    importAllBackup: vi.fn(async () => ({ notebooks: [] })),
    rebuild: vi.fn(async () => ({ report: { validNotes: 1, invalidFiles: [] } })),
    listTrash: vi.fn(async () => ({ trash: [] })),
    restoreTrash: vi.fn(async () => ({ note: NOTE })),
    purgeTrash: vi.fn(async () => ({})),
    emptyTrash: vi.fn(async () => ({ emptied: 0 })),
    ...overrides,
  };
}

function storeWithGateway(overrides: Partial<NotesGatewayLike> = {}) {
  return createNotesStore({
    gateway: gatewayStub(overrides),
    getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
    getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
    notify: vi.fn(),
  });
}

it("keeps Markdown editing and local transfers available without desktop actions in isolation", async () => {
  const store = createNotesStore({
    isolated: true,
    gateway: gatewayStub(),
    getTarget: () => ({ sceneId: "programming", workspaceId: "isolated" }),
  });
  await store.getState().load();
  await store.getState().selectNote(SNAPSHOT.notes[0]);
  store.getState().setPreview(false);
  const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
  expect(container.querySelector(".notes-content-input")).toBeTruthy();
  expect(container.querySelector(".notes-format-bar")).toBeTruthy();
  for (const selector of [".notes-attach", ".notes-use-in-chat", ".notes-format-btn[disabled]"]) {
    const button = container.querySelector<HTMLButtonElement>(selector)!;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain(t("Requires Studio Desktop"));
  }
  expect(container.querySelector(".notes-notebook-capture")).toBeNull();
  const buttons = Array.from(container.querySelectorAll("button"), button => button.textContent?.trim());
  expect(buttons).toContain(t("Export note as Markdown"));
  expect(buttons).toContain(t("Import Markdown into this notebook"));
  expect(buttons).toContain(t("Notes cloud sync"));
  await act(() => store.getState().openSyncSettings());
  expect(container.textContent).toContain(t("Local sample only"));
  const field = await within(container).findByLabelText(t("WebDAV address"));
  expect((field as HTMLInputElement).value).toBe("");
  expect(field.matches(":disabled")).toBe(true);
  expect(within(container).getByText(t("Save cloud sync settings")).matches(":disabled")).toBe(true);
});

it("shows repair only for the affected notebook and keeps website building out of data management", async () => {
  const store = storeWithGateway();
  await store.getState().load();
  const view = render(<NotesNav store={store} />);
  expect(view.queryByText(t("Build Astro site"))).toBeNull();
  expect(view.queryByRole("button", { name: t("Repair note index") })).toBeNull();
  act(() => {
    store.setState({ selectedNotebookId: "book-1", snapshot: { ...store.getState().snapshot, repairNotebookIds: ["book-1"] } });
  });
  expect(view.getByRole("button", { name: t("Repair note index") })).toBeTruthy();
  act(() => { store.setState({ selectedNotebookId: "unaffected" }); });
  expect(view.queryByRole("button", { name: t("Repair note index") })).toBeNull();
});

afterEach(() => {
  cleanup();
  for (const store of testStores) store.getState().destroy();
  testStores.clear();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("notes logic", () => {
  it("cancels a pending autosave when the store is destroyed", async () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn(async () => ({ note: NOTE }));
      const store = storeWithGateway({ save });
      await store.getState().load();
      await store.getState().selectNote(SNAPSHOT.notes[0]);
      store.getState().setDraft({ content: "Pending autosave" });
      store.getState().destroy();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("confirms the current alias and excerpt before requesting a summary, never falling back", async () => {
    const effective = {provider:"fixture",modelId:"sample",alias:"Writer",name:"Writer",fingerprint:"v1",supportsImages:false};
    const request = vi.fn(async () => ({model:effective,text:"short",inherited:true,usage:{}}));
    const summarize = vi.fn();
    const store = createNotesStore({
      gateway:gatewayStub({summarize}),
      getTarget:()=>({sceneId:"programming",workspaceId:"isolated"}),
      models:{openSettings:vi.fn(),select:vi.fn(),request,
        load:async()=>({revision:"r",effective,selection:null,models:[effective]})}
    });
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    vi.stubGlobal("confirm",confirm);
    expect(await store.getState().summarizeText("quoted")).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(await store.getState().summarizeText("quoted")).toBe("short");
    expect(confirm.mock.calls[1][0]).toContain("Writer");
    expect(request).toHaveBeenCalledWith(expect.objectContaining({confirmed:true,revision:"r",fingerprint:"v1",prompt:expect.stringContaining("quoted")}));
    await expect(store.getState().summarizeText("a".repeat(4001))).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    expect(summarize).not.toHaveBeenCalled();
    store.getState().destroy();
  });
  it("does not send article text without a model choice for the current scene", async () => {
    const summarize = vi.fn();
    const store = storeWithGateway({ summarize });
    await expect(store.getState().summarizeText("Article")).rejects.toThrow();
    store.getState().setSummaryModel({ sceneId: "another-scene", provider: "local", model: "example" });
    await expect(store.getState().summarizeText("Article")).rejects.toThrow();
    expect(summarize).not.toHaveBeenCalled();
    store.getState().destroy();
  });
  it("converts wikilinks to note links for the preview", () => {
    expect(wikilinkMarkdown("See [[Design]] and [[Roadmap]]")).toBe(
      "See [Design](zicode-note://Design) and [Roadmap](zicode-note://Roadmap)",
    );
    expect(wikilinkMarkdown("No link here")).toBe("No link here");
    expect(
      wikilinkMarkdown("```js\nconst x = [[1, 2]];\n```\nSee [[Design]]"),
    ).toBe("```js\nconst x = [[1, 2]];\n```\nSee [Design](zicode-note://Design)");
    expect(wikilinkMarkdown("Inline `[[a, b]]` and [[Design]]")).toBe(
      "Inline `[[a, b]]` and [Design](zicode-note://Design)",
    );
  });

  it("strips markdown syntax from search snippets", () => {
    expect(stripMarkdown("# Heading\n\nSome **bold** and `code` with [a link](https://x)")).toBe(
      "Heading Some bold and code with a link",
    );
    expect(stripMarkdown("- item one\n- item two")).toBe("item one item two");
  });

  it("ranks title matches above content-only matches", () => {
    const notes = [
      { title: "Changelog" },
      { title: "Roadmap" },
      { title: "Design" },
    ];
    expect(sortNotesByRelevance(notes, "road").map((note) => note.title)).toEqual([
      "Roadmap",
      "Changelog",
      "Design",
    ]);
  });

  it("marks wikilinks to non-existent notes as unresolved", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<a href="zicode-note://Roadmap">Roadmap</a><a href="zicode-note://Missing">Missing</a>';
    markUnresolvedWikilinks(root, [
      { id: "note-1", notebookId: "book-1", title: "Roadmap" },
    ]);
    expect(root.querySelector('a[href="zicode-note://Roadmap"]')?.className).toBe("");
    expect(root.querySelector('a[href="zicode-note://Missing"]')?.className).toContain(
      "notes-wikilink-unresolved",
    );
  });

  it("parses tags, dates, titles, and file names", () => {
    expect(parseTags("a, #b, c")).toEqual(["a", "b", "c"]);
    expect(formatDate("2026-07-31T08:00:00Z")).toBeTruthy();
    expect(formatDate("2020-03-01T08:00:00Z")).toContain("2020");
    expect(formatDate("invalid")).toBe("");
    expect(formatRelativeTime(new Date().toISOString())).toBeTruthy();
    expect(formatRelativeTime("invalid")).toBe("");
    expect(conversationNoteTitle("First line\nSecond")).toBe("First line");
    expect(conversationNoteTitle("x".repeat(80))).toHaveLength(61);
    expect(conversationNoteTitle("# Heading\nBody")).toBe("Heading");
    expect(conversationNoteTitle("## Deep heading\nBody")).toBe("Deep heading");
    expect(noteFrontmatter("Roadmap", ["plugin"])).toContain('title: "Roadmap"');
    expect(noteFrontmatter("Roadmap", ["plugin"])).toContain('tags: ["plugin"]');
    expect(noteFrontmatter("Roadmap", [])).not.toContain("tags:");
    expect(noteFrontmatter("Roadmap", [], "https://example.com/article")).toContain(
      'source: "https://example.com/article"',
    );
    expect(safeFileName('a/b:c')).toBe("a-b-c");
    expect(tagIcon("idea")).toBe("💡");
    expect(tagIcon("custom")).toBe("🏷️");
    expect(estimateReadingMinutes("")).toBe(0);
    expect(estimateReadingMinutes("word ".repeat(200))).toBe(1);
    expect(estimateReadingMinutes("你好世界".repeat(100))).toBe(1);
    expect(estimateReadingMinutes("こんにちは".repeat(100))).toBe(1);
  });

  it("splits text into highlighted segments case-insensitively", () => {
    expect(highlightSegments("Roadmap", "road")).toEqual([
      { text: "Road", match: true },
      { text: "map", match: false },
    ]);
    expect(highlightSegments("Roadmap", "ma")).toEqual([
      { text: "Road", match: false },
      { text: "ma", match: true },
      { text: "p", match: false },
    ]);
    expect(highlightSegments("Roadmap", "")).toEqual([{ text: "Roadmap", match: false }]);
    expect(highlightSegments("Roadmap", "xyz")).toEqual([{ text: "Roadmap", match: false }]);
    expect(highlightSegments("", "road")).toEqual([{ text: "", match: false }]);
  });

  it("builds a heading outline with stable ids", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<h1>Intro</h1><p>x</p><h2>Setup</h2><h2>Setup</h2><h3>Deep</h3><h4>Ignored</h4>";
    expect(buildHeadingOutline(root)).toEqual([
      { id: "note-h-intro", level: 1, text: "Intro" },
      { id: "note-h-setup", level: 2, text: "Setup" },
      { id: "note-h-setup-2", level: 2, text: "Setup" },
      { id: "note-h-deep", level: 3, text: "Deep" },
    ]);
    expect(root.querySelector("h4")?.id).toBe("");
  });

  it("finds the active outline heading near the reading line", () => {
    expect(findActiveOutlineId([], 0)).toBeNull();
    const items = [
      { id: "a", top: 20 },
      { id: "b", top: 300 },
      { id: "c", top: 700 },
    ];
    expect(findActiveOutlineId(items, 0)).toBe("a");
    expect(findActiveOutlineId(items, 0, 400)).toBe("b");
    expect(findActiveOutlineId([{ id: "x", top: 200 }], 0, 80)).toBe("x");
  });

  it("builds the notebook tree and tag suggestions", () => {
    const map = buildChildrenByParent(SNAPSHOT.notebooks);
    expect(map.get(null)?.map((n) => n.id)).toEqual(["book-1"]);
    expect(map.get("book-1")?.map((n) => n.id)).toEqual(["book-2"]);
    expect(allTagSuggestions(["custom"])).toContain("inbox");
  });

});

describe("notes store", () => {
  it("auto-expands root notebooks on first load", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    expect(store.getState().expandedNotebookIds.has("book-1")).toBe(true);
    expect(store.getState().expandedNotebookIds.has("book-2")).toBe(false);
  });

  it("maps a closed Pi runtime to the localized recovery message", () => {
    const closed = new Error("Pi RPC request failed: ProcessClosed");
    expect(localizeNotesHostError(closed).message).toBe(
      t("Pi runtime is disconnected. Try again or start a new session."),
    );
  });

  it("localizes known host API errors for the active locale", () => {
    const permission = new Error(
      "Grant Notes network access in Plugin Manager before capturing a web page",
    ) as Error & { code?: string };
    permission.code = "permission_denied";
    expect(localizeNotesHostError(permission).message).toBe(
      t(
        "Grant Notes network access in Plugin Manager before capturing a web page",
      ),
    );

    const quota = new Error("Notes backup contains too many notes") as Error & {
      code?: string;
    };
    quota.code = "quota_exceeded";
    expect(localizeNotesHostError(quota).message).toBe(
      t("Notes backup contains too many notes"),
    );

    const captureFailed = new Error("Cannot retrieve the web page") as Error & {
      code?: string;
    };
    captureFailed.code = "capture_failed";
    expect(localizeNotesHostError(captureFailed).message).toBe(
      t("Cannot retrieve the page. Check your network or proxy settings."),
    );

    const unknown = new Error("Unrelated failure");
    expect(localizeNotesHostError(unknown)).toBe(unknown);
  });

  it("loads backlinks for the selected note and skips self-links", async () => {
    const store = storeWithGateway({
      knowledge: vi.fn(async () => ({
        snapshot: {
          links: [
            {
              fromNotebookId: "book-2",
              fromNoteId: "note-2",
              fromTitle: "Source Note",
              toNotebookId: "book-1",
              toNoteId: "note-1",
              toTitle: "Roadmap",
              kind: "wikilink",
            },
            {
              fromNotebookId: "book-1",
              fromNoteId: "note-1",
              fromTitle: "Roadmap",
              toNotebookId: "book-1",
              toNoteId: "note-1",
              toTitle: "Roadmap",
              kind: "reference",
            },
            {
              fromNotebookId: "book-3",
              fromNoteId: "note-3",
              fromTitle: "Other",
              toNotebookId: "book-9",
              toNoteId: "note-9",
              toTitle: "Other",
              kind: "wikilink",
            },
          ],
          similar: [
            {
              leftNotebookId: "book-1",
              leftNoteId: "note-1",
              leftTitle: "Roadmap",
              rightNotebookId: "book-2",
              rightNoteId: "note-2",
              rightTitle: "Source Note",
              sharedTags: ["plugin"],
            },
          ],
        },
      })),
    });
    store.setState({ selectedNote: NOTE });
    await store.getState().loadBacklinks(NOTE);
    expect(store.getState().backlinks).toEqual([
      { notebookId: "book-2", noteId: "note-2", title: "Source Note", kind: "wikilink" },
    ]);
    expect(store.getState().similarNotes).toEqual([
      { notebookId: "book-2", noteId: "note-2", title: "Source Note", sharedTags: ["plugin"] },
    ]);
  });

  it("ignores a stale backlinks response after a newer note is selected", async () => {
    type KnowledgeResponse = Awaited<ReturnType<NotesGatewayLike["knowledge"]>>;
    let resolveFirst!: (value: KnowledgeResponse) => void;
    let resolveSecond!: (value: KnowledgeResponse) => void;
    const first = new Promise<KnowledgeResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<KnowledgeResponse>((resolve) => {
      resolveSecond = resolve;
    });
    const knowledge = vi
      .fn<NotesGatewayLike["knowledge"]>()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    const store = storeWithGateway({ knowledge });

    store.setState({ selectedNote: NOTE });
    store.setState({ selectedNote: { ...NOTE, id: "note-2" } });
    expect(knowledge).toHaveBeenCalledTimes(2);

    resolveSecond({
      snapshot: {
        links: [
          {
            fromNotebookId: "book-2",
            fromNoteId: "note-2",
            fromTitle: "Newer",
            toNotebookId: "book-1",
            toNoteId: "note-2",
            toTitle: "Roadmap",
            kind: "wikilink",
          },
        ],
      },
    });
    await waitFor(() => expect(store.getState().backlinks[0]?.title).toBe("Newer"));

    resolveFirst({
      snapshot: {
        links: [
          {
            fromNotebookId: "book-2",
            fromNoteId: "note-2",
            fromTitle: "Older",
            toNotebookId: "book-1",
            toNoteId: "note-1",
            toTitle: "Roadmap",
            kind: "wikilink",
          },
        ],
      },
    });
    await first;
    await Promise.resolve();

    expect(store.getState().backlinks).toEqual([
      { notebookId: "book-2", noteId: "note-2", title: "Newer", kind: "wikilink" },
    ]);
  });

  it("suggests and inserts a wikilink while typing [[", async () => {
    const twoNoteSnapshot: NotesSnapshot = {
      notebooks: [{ id: "book-1", title: "Projects", icon: "🚀", noteCount: 2 }],
      notes: [
        { id: "note-1", notebookId: "book-1", title: "Roadmap", updatedAt: "2026-07-31T08:00:00Z" },
        { id: "note-2", notebookId: "book-1", title: "Design", updatedAt: "2026-07-31T09:00:00Z" },
      ],
      tags: [],
    };
    const app = setupNotesApp({
      gateway: gatewayStub({
        list: vi.fn(async () => ({ snapshot: twoNoteSnapshot })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    (await within(nav).findByTitle(NOTE.title)).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    (content.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-content-input")).toBeTruthy());
    const textarea = content.querySelector(".notes-content-input") as HTMLTextAreaElement;
    textarea.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!setter) throw new Error("textarea value setter missing");
    setter.call(textarea, "See [[Des");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));

    await waitFor(() => {
      expect(content.querySelector(".notes-link-suggestions")).toBeTruthy();
    });
    const suggestion = [...content.querySelectorAll(".notes-link-suggestion")].find((button) =>
      (button.textContent ?? "").includes("Design"),
    ) as HTMLButtonElement;
    suggestion.click();

    await waitFor(() => {
      expect((content.querySelector(".notes-content-input") as HTMLTextAreaElement).value).toBe(
        "See [[Design]]",
      );
    });

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("navigates wikilink suggestions with arrow keys", async () => {
    const threeNoteSnapshot: NotesSnapshot = {
      notebooks: [{ id: "book-1", title: "Projects", icon: "🚀", noteCount: 3 }],
      notes: [
        { id: "note-1", notebookId: "book-1", title: "Roadmap", updatedAt: "2026-07-31T08:00:00Z" },
        { id: "note-2", notebookId: "book-1", title: "Design", updatedAt: "2026-07-31T09:00:00Z" },
        { id: "note-3", notebookId: "book-1", title: "Demo", updatedAt: "2026-07-31T10:00:00Z" },
      ],
      tags: [],
    };
    const app = setupNotesApp({
      gateway: gatewayStub({
        list: vi.fn(async () => ({ snapshot: threeNoteSnapshot })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    (await within(nav).findByTitle(NOTE.title)).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    (content.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-content-input")).toBeTruthy());
    const textarea = content.querySelector(".notes-content-input") as HTMLTextAreaElement;
    textarea.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!setter) throw new Error("textarea value setter missing");
    setter.call(textarea, "See [[De");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));

    await waitFor(() =>
      expect(content.querySelectorAll(".notes-link-suggestion").length).toBeGreaterThanOrEqual(2),
    );
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
    await waitFor(() => {
      const active = content.querySelector(".notes-link-suggestion.is-active");
      expect(active?.textContent ?? "").toContain("Design");
    });
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );

    await waitFor(() => {
      expect((content.querySelector(".notes-content-input") as HTMLTextAreaElement).value).toBe(
        "See [[Design]]",
      );
    });

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("renders the markdown format bar and wraps the selection in bold", async () => {
    const app = setupNotesApp({
      gateway: gatewayStub({
        list: vi.fn(async () => ({ snapshot: SNAPSHOT })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() =>
      expect(nav.querySelector(".notes-list-item.notes-tree-note")).toBeTruthy(),
    );
    (nav.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    (content.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-format-bar")).toBeTruthy());

    const textarea = content.querySelector(".notes-content-input") as HTMLTextAreaElement;
    textarea.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!setter) throw new Error("textarea value setter missing");
    setter.call(textarea, "hello world");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.setSelectionRange(6, 11);

    const bold = [...content.querySelectorAll(".notes-format-btn")].find(
      (button) => (button.getAttribute("aria-label") ?? "").includes("加粗"),
    ) as HTMLButtonElement;
    expect(bold).toBeTruthy();
    bold.click();
    await waitFor(() => {
      expect(
        (content.querySelector(".notes-content-input") as HTMLTextAreaElement).value,
      ).toBe("hello **world**");
    });

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("converts the selected CSV text into a Markdown table", async () => {
    const app = setupNotesApp({
      gateway: gatewayStub({
        list: vi.fn(async () => ({ snapshot: SNAPSHOT })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() =>
      expect(nav.querySelector(".notes-list-item.notes-tree-note")).toBeTruthy(),
    );
    (nav.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    (content.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-format-bar")).toBeTruthy());

    const textarea = content.querySelector(".notes-content-input") as HTMLTextAreaElement;
    textarea.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!setter) throw new Error("textarea value setter missing");
    setter.call(textarea, "name,age\nAlice,30");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.setSelectionRange(0, 17);

    const csvButton = [...content.querySelectorAll(".notes-format-btn")].find(
      (button) => (button.getAttribute("aria-label") ?? "").includes("CSV"),
    ) as HTMLButtonElement;
    expect(csvButton).toBeTruthy();
    csvButton.click();
    await waitFor(() => {
      expect(
        (content.querySelector(".notes-content-input") as HTMLTextAreaElement).value,
      ).toBe("| name | age |\n| --- | --- |\n| Alice | 30 |");
    });

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("keeps the editing position when preview closes, only for the same note and text", async () => {
    const other = { ...NOTE, id: "note-2", title: "Second note" };
    const store = storeWithGateway({
      get: vi.fn(async (_sceneId, _workspaceId, _notebookId, id) => ({ note: id === other.id ? other : NOTE })),
    });
    await store.getState().selectNote(NOTE);
    const view = render(<NotesContent store={store} />);
    const text = () => {
      const textarea = view.getByRole("textbox", { name: t("Note content") });
      if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("Expected note textarea");
      return textarea;
    };
    const edit = () => fireEvent.click(view.getByRole("button", { name: t("Source code") + " (Ctrl+E)" }));
    const preview = () => fireEvent.click(view.getByRole("button", { name: t("Preview") + " (Ctrl+E)" }));
    edit();
    text().setSelectionRange(3, 9, "backward");
    text().scrollTop = 240;
    preview();
    expect(view.queryByRole("textbox", { name: t("Note content") })).toBeNull();
    edit();
    expect([text().selectionStart, text().selectionEnd, text().selectionDirection, text().scrollTop])
      .toEqual([3, 9, "backward", 240]);

    preview();
    await act(async () => store.getState().selectNote(other));
    await act(async () => store.getState().selectNote(NOTE));
    edit();
    expect(text().selectionStart).toBe(text().selectionEnd);
    expect(text().scrollTop).toBe(0);

    text().setSelectionRange(3, 9, "backward");
    preview();
    act(() => store.getState().setDraft({ content: "Changed while in preview" }));
    edit();
    expect(text().value).toBe("Changed while in preview");
    expect(text().selectionStart).toBe(text().selectionEnd);
  });

  it("closes the mobile function-area drawer when a note is selected", async () => {
    const store = storeWithGateway();
    const requests: Array<{ open?: boolean }> = [];
    const listener = (event: Event) => {
      requests.push((event as CustomEvent<{ open?: boolean }>).detail);
    };
    document.addEventListener("zicode:function-area-request", listener);
    try {
      await store.getState().load();
      await store.getState().selectNote(SNAPSHOT.notes[0]);
      expect(requests.some((detail) => detail.open === false)).toBe(true);
    } finally {
      document.removeEventListener("zicode:function-area-request", listener);
    }
  });

  it("does not duplicate the shell project row inside the notes navigation", () => {
    const store = storeWithGateway();
    const { container } = render(<NotesNav store={store} />);
    // The plugin shell already renders the project row for every application;
    // Notes must not render its own duplicate project header on top of it.
    expect(container.querySelector(".notes-project-header")).toBeNull();
  });

  it("highlights the search query inside note titles", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    store.getState().setQuery("road");
    const { container } = render(<NotesNav store={store} />);
    expect(store.getState().query).toBe("road");
    expect((container.querySelector(".notes-search-input") as HTMLInputElement).value).toBe("road");
    expect(container.textContent).toContain("Roadmap");
    expect(container.querySelector(".notes-list-item strong")?.textContent).toBe("Roadmap");
    await waitFor(() =>
      expect(container.querySelector("mark.notes-search-hit")).toBeTruthy(),
    );
    const marks = [...container.querySelectorAll("mark.notes-search-hit")];
    expect(marks.some((mark) => mark.textContent === "Road")).toBe(true);
    store.getState().setQuery("");
  });

  it("keeps matchless notebooks collapsed while searching", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    store.getState().setQuery("road");
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() => {
      expect(container.querySelectorAll(".notes-notebook-branch").length).toBe(2);
    });
    const branch = (id: string) =>
      container.querySelector(
        `.notes-notebook-branch[data-notebook-id="${id}"]`,
      ) as HTMLDetailsElement | null;
    expect(branch("book-1")?.hasAttribute("open")).toBe(true);
    expect(branch("book-2")?.hasAttribute("open")).toBe(false);
    store.getState().setQuery("");
  });

  it("highlights query matches in filtered results", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    store.getState().setQuery("road");
    await store.getState().applyFilter({ tag: "idea" });
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelector("mark.notes-search-hit")).toBeTruthy(),
    );
    expect(container.querySelector(".notes-results-title")?.textContent).toContain("idea");
    store.getState().setQuery("");
  });

  it("announces the filtered result count to assistive tech", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().applyFilter({ tag: "idea" });
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() => {
      expect(container.querySelector(".notes-results-meta > span")).toBeTruthy();
    });
    expect(
      container
        .querySelector(".notes-results-meta > span")
        ?.getAttribute("aria-live"),
    ).toBe("polite");
  });

  it("opens the source explicitly in the current Notes scope without replacing the editor", async () => {
    const url = "https://example.invalid/article?q=one#part";
    let finish!: () => void;
    const onOpenSource = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const store = createNotesStore({
      gateway: gatewayStub({ get: vi.fn(async () => ({ note: { ...NOTE, source: { url } } })) }),
      getTarget: () => ({ sceneId: "scene", workspaceId: "workspace" }),
      onOpenSource,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    const view = render(<NotesContent store={store} />);
    const link = view.getByRole("link", { name: url });
    const editor = view.getByRole("textbox", { name: t("Note content") }) as HTMLTextAreaElement;
    expect(onOpenSource).not.toHaveBeenCalled();
    expect(fireEvent.click(link)).toBe(false);
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpenSource).toHaveBeenCalledOnce();
    expect(onOpenSource).toHaveBeenCalledWith(url, expect.objectContaining({ sceneId: "scene", workspaceId: "workspace" }));
    expect(link.getAttribute("aria-busy")).toBe("true");
    fireEvent.change(editor, { target: { value: "Edited while the source opens" } });
    editor.focus();
    editor.setSelectionRange(0, 6);
    finish();
    await waitFor(() => expect(link.hasAttribute("aria-busy")).toBe(false));
    expect(view.getByRole("textbox", { name: t("Note content") })).toBe(editor);
    expect(document.activeElement).toBe(editor);
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([0, 6]);
    expect(editor.value).toBe("Edited while the source opens");
  });

  it("copies the extracted markdown from the capture preview", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", {
      ...globalThis.navigator,
      clipboard: { writeText },
    });
    const store = storeWithGateway({
      capturePreview: vi.fn(async () => ({
        title: "Example",
        markdown: "# Example\n\nbody",
        finalUrl: "https://example.com/",
        duplicate: false,
      })),
    });
    await store.getState().load();
    store.getState().setMode("capture");
    const { container } = render(<NotesContent store={store} />);
    const urlInput = container.querySelector(
      'input[type="url"]',
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(urlInput, "https://example.com/");
    urlInput.dispatchEvent(new Event("input", { bubbles: true }));
    const previewButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".notes-form-actions button",
      ),
    ).find((button) => button.textContent?.includes(t("Preview")));
    previewButton?.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-capture-preview")).toBeTruthy(),
    );
    const stats = container.querySelector(".notes-capture-preview-stats");
    expect(stats?.textContent).toContain("11");
    expect(container.querySelector(".notes-capture-preview-full")).toBeNull();
    const expand = container.querySelector(
      ".notes-capture-expand",
    ) as HTMLButtonElement;
    expand.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-capture-preview-full")).toBeTruthy(),
    );
    expect(
      container.querySelector(".notes-capture-preview-full")?.textContent,
    ).toContain("Example");
    expand.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-capture-preview-full")).toBeNull(),
    );
    const copyButton = container.querySelector(
      ".notes-capture-copy",
    ) as HTMLButtonElement;
    copyButton.click();
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("# Example\n\nbody"),
    );
  });

  it("shows the first-run guide when a notebook has no notes yet", async () => {
    localStorage.clear();
    const store = storeWithGateway({ list: vi.fn(async () => ({ snapshot: { ...SNAPSHOT, notes: [] } })) });
    await store.getState().load();
    const { container } = render(<NotesContent store={store} />);
    expect(container.querySelector("[data-first-run-guide]")).toBeTruthy();
  });

  it("summarizes the captured article with Pi and shows the digest", async () => {
    const summarize = vi.fn(async () => ({
      summary: "要点一\n要点二",
      model: "deepseek-v4-flash",
      charCount: 7,
    }));
    const store = storeWithGateway({ summarize });
    store.getState().setSummaryModel({ sceneId: "programming", provider: "local", model: "example" });
    await store.getState().load();
    store.getState().setMode("capture");
    const { container } = render(<NotesContent store={store} />);
    const urlInput = container.querySelector(
      'input[type="url"]',
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(urlInput, "https://example.com/");
    urlInput.dispatchEvent(new Event("input", { bubbles: true }));
    const previewButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".notes-form-actions button",
      ),
    ).find((button) => button.textContent?.includes(t("Preview")));
    previewButton?.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-capture-preview")).toBeTruthy(),
    );
    const summarizeButton = container.querySelector(
      ".notes-capture-summarize",
    ) as HTMLButtonElement;
    summarizeButton.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-capture-summary")).toBeTruthy(),
    );
    expect(
      container.querySelector(".notes-capture-summary pre")?.textContent,
    ).toContain("要点一");
    expect(summarize).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      expect.objectContaining({ title: "Example" }),
    );
  });

  it("clears the search query when showing all notes", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    store.getState().setQuery("road");
    await store.getState().applyFilter({});
    expect(store.getState().query).toBe("");
  });

  it("carries the selected editor text into the chat", async () => {
    const onUseInChat = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    await store.getState().load();
    await store.getState().selectNote({
      ...SNAPSHOT.notes[0],
      title: "Selection",
    });
    const { container } = render(<NotesContent store={store} />);
    // switch to edit mode
    const editTab = container.querySelector(".notes-edit-tab") as HTMLButtonElement;
    editTab.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(".notes-content-input") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(textarea, "Safe content with a selected part");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => expect(textarea.value).toBe("Safe content with a selected part"));
    textarea.setSelectionRange(5, 28);
    textarea.dispatchEvent(new Event("select", { bubbles: true }));
    const useInChat = container.querySelector(".notes-use-in-chat") as HTMLButtonElement;
    useInChat.click();
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledTimes(1));
    expect(onUseInChat.mock.calls[0][1]).toBe("content with a selected");
  });

  it("carries selected preview text into the chat", async () => {
    const onUseInChat = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    await store.getState().load();
    await store.getState().selectNote({
      ...SNAPSHOT.notes[0],
      title: "Preview selection",
    });
    const { container } = render(<NotesContent store={store} />);
    const previewEl = container.querySelector(".notes-preview") as HTMLElement;
    await waitFor(() => expect(previewEl).toBeTruthy());
    // Simulate a window selection anchored inside the rendered preview.
    const selectionStub = {
      rangeCount: 1,
      anchorNode: previewEl,
      focusNode: previewEl,
      toString: () => "highlighted phrase",
    };
    vi.spyOn(window, "getSelection").mockReturnValue(selectionStub as unknown as Selection);
    const useInChat = container.querySelector(".notes-use-in-chat") as HTMLButtonElement;
    useInChat.click();
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledTimes(1));
    expect(onUseInChat.mock.calls[0][1]).toBe("highlighted phrase");
  });

  it("saves pending edits before discussing a note in chat", async () => {
    const onUseInChat = vi.fn();
    const gateway = gatewayStub();
    const store = createNotesStore({
      gateway,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    await store.getState().load();
    await store.getState().selectNote({ ...SNAPSHOT.notes[0], title: "Dirty note" });
    const note = store.getState().selectedNote as Note;
    store.getState().setDraft({ content: "unsaved edit" });
    expect(store.getState().dirty).toBe(true);
    await store.getState().discussInChat(note, "");
    expect(gateway.save).toHaveBeenCalledTimes(1);
    expect(onUseInChat).toHaveBeenCalledTimes(1);
    expect(onUseInChat.mock.calls[0][0].title).toBe("Updated");
  });

  it("expands and collapses a notebook from its summary without a toggle fight", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-notebook-summary")).toBeTruthy(),
    );
    const branch = container.querySelector(
      ".notes-notebook-branch",
    ) as HTMLDetailsElement;
    const summary = container.querySelector(
      ".notes-notebook-summary",
    ) as HTMLElement;

    summary.click();
    await waitFor(() => expect(branch.open).toBe(false));

    summary.click();
    await waitFor(() => expect(branch.open).toBe(true));
  });

  it("collapses and re-expands a nav section from its summary", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-nav-section")).toBeTruthy(),
    );
    const section = container.querySelector(
      ".notes-nav-section",
    ) as HTMLDetailsElement;
    const summary = container.querySelector(
      ".notes-nav-section-title",
    ) as HTMLElement;

    expect(section.open).toBe(true);
    summary.click();
    await waitFor(() => expect(section.open).toBe(false));
    summary.click();
    await waitFor(() => expect(section.open).toBe(true));
  });

  it("moves focus between notebook summaries and notes with arrow keys", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-notebook-summary")).toBeTruthy(),
    );

    const summary = container.querySelector(
      ".notes-notebook-summary",
    ) as HTMLElement;

    summary.focus();
    summary.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(document.activeElement?.matches(".notes-tree-note")).toBe(true);
  });

  it("jumps to the first and last tree item with Home and End", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-notebook-summary")).toBeTruthy(),
    );

    const firstSummary = container.querySelector(
      ".notes-notebook-summary",
    ) as HTMLElement;

    const note = container.querySelector(".notes-tree-note") as HTMLElement;
    note.focus();
    note.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
    );
    expect(document.activeElement?.textContent).toContain("Journal");

    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(firstSummary);
  });

  it("expands and collapses a notebook with left/right arrow keys", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-notebook-summary")).toBeTruthy(),
    );

    const summary = container.querySelector(
      ".notes-notebook-summary",
    ) as HTMLElement;
    const branch = summary.closest("details") as HTMLDetailsElement;
    expect(branch.open).toBe(true);

    summary.focus();
    summary.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    await waitFor(() => expect(branch.open).toBe(false));

    summary.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await waitFor(() => expect(branch.open).toBe(true));
  });

  it("drags a note to another notebook with a live ghost and drop highlight", async () => {
    const moveNote = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        _payload: {
          notebookId: string;
          noteId: string;
          targetNotebookId: string;
          expectedVersion?: number;
        },
      ) => ({}),
    );
    const store = storeWithGateway({ moveNote });
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-list-item.notes-tree-note")).toBeTruthy(),
    );

    const note = container.querySelector(
      ".notes-list-item.notes-tree-note",
    ) as HTMLElement;
    const targetBranch = [...container.querySelectorAll(".notes-notebook-branch")].find(
      (branch) =>
        (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Journal"),
    ) as HTMLDetailsElement;
    expect(targetBranch).toBeTruthy();

    // jsdom has no layout engine, so hit-testing returns nothing; route every
    // probe to the target notebook branch to exercise the drop pipeline.
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = (() => targetBranch) as unknown as typeof document.elementFromPoint;
    try {
      note.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: 10,
          clientY: 10,
          button: 0,
          buttons: 1,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
        }),
      );
      document.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: 30,
          clientY: 10,
          button: 0,
          buttons: 1,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
        }),
      );
      await waitFor(() =>
        expect(document.body.classList.contains("notes-dragging")).toBe(true),
      );
      expect(document.querySelector(".notes-drag-ghost")).toBeTruthy();
      expect(targetBranch.classList.contains("drop-target")).toBe(true);

      document.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: 30,
          clientY: 10,
          button: 0,
          buttons: 0,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
        }),
      );
      await waitFor(() => expect(moveNote).toHaveBeenCalled());
      const payload = moveNote.mock.calls[0][2] as {
        notebookId: string;
        noteId: string;
        targetNotebookId: string;
      };
      expect(payload.notebookId).toBe("book-1");
      expect(payload.noteId).toBe("note-1");
      expect(payload.targetNotebookId).toBe("book-2");
      expect(document.querySelector(".notes-drag-ghost")).toBeNull();
      expect(document.body.classList.contains("notes-dragging")).toBe(false);
    } finally {
      if (originalElementFromPoint === undefined) {
        delete (document as unknown as Record<string, unknown>).elementFromPoint;
      } else {
        document.elementFromPoint = originalElementFromPoint;
      }
    }
  });

  it("cancels a note drag without moving it and ignores another pointer", async () => {
    const moveNote = vi.fn(async () => ({}));
    const store = storeWithGateway({ moveNote });
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    const note = container.querySelector(".notes-tree-note") as HTMLElement;
    const target = [...container.querySelectorAll(".notes-notebook-branch")].find(
      branch => (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Journal"),
    ) as HTMLElement;
    expect(note).toBeTruthy();
    expect(target).toBeTruthy();
    const originalHitTest = document.elementFromPoint;
    document.elementFromPoint = () => target;

    const pointer = (type: string, id: number, x: number) =>
      new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10,
        button: 0, buttons: type === "pointermove" ? 1 : 0, pointerId: id, pointerType: "touch" });
    note.dispatchEvent(pointer("pointerdown", 1, 10));
    document.dispatchEvent(pointer("pointermove", 1, 30));
    await waitFor(() => expect(document.querySelector(".notes-drag-ghost")).toBeTruthy());

    document.dispatchEvent(pointer("pointerup", 2, 30));
    expect(document.querySelector(".notes-drag-ghost")).toBeTruthy();
    document.dispatchEvent(pointer("pointercancel", 1, 30));

    await waitFor(() => expect(document.querySelector(".notes-drag-ghost")).toBeNull());
    expect(document.body.classList.contains("notes-dragging")).toBe(false);
    expect(store.getState().dragTargetId).toBeNull();
    expect(moveNote).not.toHaveBeenCalled();
    if (originalHitTest) document.elementFromPoint = originalHitTest;
    else delete (document as unknown as Record<string, unknown>).elementFromPoint;
  });

  it("does not start a drag from the nested pin button", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-tree-note .notes-pin-btn")).toBeTruthy(),
    );
    const pinButton = container.querySelector(
      ".notes-tree-note .notes-pin-btn",
    ) as HTMLButtonElement;
    pinButton.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: 10,
        clientY: 10,
        button: 0,
        buttons: 1,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    document.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: 30,
        clientY: 10,
        button: 0,
        buttons: 1,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    expect(document.body.classList.contains("notes-dragging")).toBe(false);
  });

  it("lists trash and restores or purges trashed notes", async () => {
    const listTrash = vi.fn(async () => ({
      trash: [
        {
          notebookId: "book-1",
          note: { ...SNAPSHOT.notes[0], version: "trash-version" },
          deletedAt: "2026-08-09T00:00:00Z",
        },
      ],
    }));
    const restoreTrash = vi.fn(async () => ({ note: NOTE }));
    const purgeTrash = vi.fn(async () => ({}));
    const store = storeWithGateway({ listTrash, restoreTrash, purgeTrash });
    await store.getState().loadTrash();
    expect(store.getState().trash).toHaveLength(1);
    expect(store.getState().trash[0].note.title).toBe("Roadmap");

    await store.getState().restoreFromTrash(store.getState().trash[0]);
    expect(restoreTrash).toHaveBeenCalledWith("programming", "ws-1", "book-1", "note-1", {
      version: "trash-version", deletedAt: "2026-08-09T00:00:00Z", trashToken: undefined,
    });
    expect(listTrash).toHaveBeenCalledTimes(2);

    await store.getState().purgeFromTrash(store.getState().trash[0]);
    expect(purgeTrash).toHaveBeenCalledWith("programming", "ws-1", "book-1", "note-1", {
      version: "trash-version", deletedAt: "2026-08-09T00:00:00Z", trashToken: undefined,
    });
  });

  it("empties the trash through the store", async () => {
    const entry = { notebookId: "book-1", note: { ...SNAPSHOT.notes[0], version: "trash-version" }, deletedAt: "2026-08-09T00:00:00Z" };
    const listTrash = vi.fn(async () => ({ trash: [entry] }));
    const emptyTrash = vi.fn(async () => ({ emptied: 2 }));
    const purgeTrash = vi.fn(async () => ({}));
    const store = storeWithGateway({ listTrash, emptyTrash, purgeTrash });
    await store.getState().loadTrash();
    await store.getState().emptyTrash();
    expect(emptyTrash).not.toHaveBeenCalled();
    expect(purgeTrash).toHaveBeenCalledWith("programming", "ws-1", "book-1", "note-1", {
      version: entry.note.version, deletedAt: entry.deletedAt, trashToken: undefined,
    });
    expect(listTrash).toHaveBeenCalledTimes(2);
  });

  it("renders the trash view with restore and purge actions", async () => {
    const listTrash = vi.fn(async () => ({
      trash: [
        {
          notebookId: "book-1",
          note: SNAPSHOT.notes[0],
          deletedAt: "2026-08-09T00:00:00Z",
        },
      ],
    }));
    const store = storeWithGateway({ listTrash });
    await store.getState().load();
    await store.getState().loadTrash();
    store.getState().setMode("trash");
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() => expect(container.querySelector(".notes-trash-panel")).toBeTruthy());
    expect(container.textContent).toContain(t("Trash"));
    expect(container.textContent).toContain("Roadmap");
    expect(container.querySelector(".notes-trash-restore")).toBeTruthy();
    expect(container.querySelector(".notes-trash-purge")).toBeTruthy();
    expect(container.textContent).toContain("Projects");
    const emptyBtn = container.querySelector(".notes-trash-empty") as HTMLButtonElement;
    expect(emptyBtn).toBeTruthy();
    expect(emptyBtn.textContent).toContain(t("Empty trash"));
    await waitFor(() => expect(emptyBtn.disabled).toBe(false));
    fireEvent.click(emptyBtn);
    await waitFor(() =>
      expect(container.querySelector(".notes-trash-empty")?.textContent).toContain(
        t("Confirm empty trash"),
      ),
    );
  });

  it("shows the empty trash state", async () => {
    const store = storeWithGateway();
    await store.getState().loadTrash();
    store.getState().setMode("trash");
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() => expect(container.textContent).toContain(t("Trash is empty")));
  });

  it("does not create a widget note in the workspace opened during its lookup", async () => {
    let workspace = "original";
    let releaseOriginal: (() => void) | undefined;
    const list = vi.fn(async (_scene: string, owner: string) => {
      if (owner === "original") await new Promise<void>(resolve => { releaseOriginal = resolve; });
      return { snapshot: SNAPSHOT };
    });
    const gateway = gatewayStub({ list });
    const app = setupNotesApp({
      gateway,
      getTarget: () => ({ sceneId: "programming", workspaceId: workspace }),
    });
    if (!app) throw Error("Notes app missing");
    try {
      const pending = app.openWidgetShortcut("new");
      expect(list).toHaveBeenCalledWith("programming", "original", expect.any(Object));
      workspace = "next";
      await app.setTarget();
      releaseOriginal?.();
      await pending;
      expect(gateway.create).not.toHaveBeenCalled();

      await app.openWidgetShortcut("new");
      expect(gateway.create).toHaveBeenCalledExactlyOnceWith(
        "programming", "next", "book-1", expect.any(Object),
      );
    } finally {
      app.destroy();
    }
  });

  it("handles Ctrl+N, Ctrl+Shift+T, and Ctrl+S notes shortcuts", async () => {
    const create = vi.fn(async () => ({ note: { ...NOTE, id: "note-9", title: "Untitled note" } }));
    const save = vi.fn(async () => ({ note: { ...NOTE, title: "Untitled note" } }));
    const app = setupNotesApp({
      gateway: gatewayStub({ create, save }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    expect(create).toHaveBeenCalledTimes(1);

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "t",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(content.querySelector(".notes-trash-panel")).toBeTruthy());

    const allNotes = [...nav.querySelectorAll(".notes-nav-button")].find((button) =>
      (button.textContent ?? "").includes(t("All notes")),
    ) as HTMLButtonElement;
    allNotes.click();
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());
    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    fireEvent.click(content.querySelector(".notes-edit-tab") as HTMLButtonElement);
    fireEvent.change(content.querySelector(".notes-content-input") as HTMLTextAreaElement, {
      target: { value: "# Updated shortcut content" },
    });
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(save).toHaveBeenCalled());

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("duplicates the current note with Ctrl+D", async () => {
    const create = vi.fn(async () => ({
      note: { ...NOTE, id: "note-9", title: "Roadmap (副本)" },
    }));
    const list = vi.fn(async () => ({
      snapshot: {
        ...SNAPSHOT,
        notes: [
          ...SNAPSHOT.notes,
          { id: "note-9", notebookId: "book-1", title: "Roadmap (副本)" },
        ],
      },
    }));
    const app = setupNotesApp({
      gateway: gatewayStub({ create, list }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      "book-1",
      expect.objectContaining({ title: "Roadmap (副本)" }),
    );

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("copies the current note markdown with Ctrl+Shift+C", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const app = setupNotesApp({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(String(writeText.mock.calls[0][0])).toContain("# Plan");

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("discusses the current note with Ctrl+Enter", async () => {
    const onUseInChat = vi.fn();
    const app = setupNotesApp({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledTimes(1));

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("discusses only the selected text with Ctrl+Enter in edit mode", async () => {
    const onUseInChat = vi.fn();
    const app = setupNotesApp({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    (content.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-content-input")).toBeTruthy());
    const textarea = content.querySelector(".notes-content-input") as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(2, 6);

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledTimes(1));
    expect(onUseInChat.mock.calls[0][1]).toBe("Plan");

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("indents the note content with Tab", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "ab" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(1, 1);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("a  b"));
  });

  it("wraps the selected note content in bold with Ctrl+B", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "ab" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(0, 2);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "b",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("**ab**"));
  });

  it("wraps the selected note content in italics with Ctrl+I", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "ab" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(0, 2);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "i",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("*ab*"));
  });

  it("dedents the note content with Shift+Tab", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "  ab" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(3, 3);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("ab"));
  });

  it("indents the selected line with Tab instead of replacing the selection", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "abc" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(1, 2);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("  abc"));
  });

  it("continues a bullet list on Enter", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "- item" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("- item\n- "));
  });

  it("continues an asterisk bullet list on Enter with the same marker", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "* todo" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("* todo\n* "));
  });

  it("increments a numbered list on Enter", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "1. first" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(8, 8);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("1. first\n2. "));
  });

  it("increments a parenthesized numbered list on Enter", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "1) step" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(7, 7);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("1) step\n2) "));
  });

  it("ends a list when Enter is pressed on an empty bullet", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "- " });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(2, 2);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe(""));
  });

  it("keeps Shift+Enter as a plain newline instead of continuing a list", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "- item" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("- item"));
  });

  it("does not continue a list while an IME composition is in progress", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "- item" });
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const textarea = container.querySelector(
      ".notes-content-input",
    ) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(store.getState().draftContent).toBe("- item"));
  });

  it("does not move focus from the title during an IME composition", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    (container.querySelector(".notes-edit-tab") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-content-input")).toBeTruthy(),
    );
    const title = container.querySelector(
      ".notes-title-input",
    ) as HTMLInputElement;
    title.focus();
    title.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.activeElement).toBe(title);
  });

  it("does not discuss an empty note with Ctrl+Enter", async () => {
    const onUseInChat = vi.fn();
    const app = setupNotesApp({
      gateway: gatewayStub({
        get: vi.fn(async () => ({ note: { ...NOTE, content: "" } })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      onUseInChat,
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onUseInChat).not.toHaveBeenCalled();

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("downloads the current note with Ctrl+Shift+D", async () => {
    const downloadFile = vi.fn();
    const app = setupNotesApp({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      downloadFile,
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "d",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("toggles edit and preview with Ctrl+E", async () => {
    const app = setupNotesApp({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    const nav = document.createElement("div");
    const content = document.createElement("div");
    document.body.append(nav, content);
    app?.renderNavigation(nav);
    app?.renderContent(content);
    document.body.dataset.activePlugin = "com.zicode.notes";
    await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());

    const notebookBranch = [...nav.querySelectorAll(".notes-notebook-branch")].find((branch) =>
      (branch.querySelector(".notes-notebook-title")?.textContent ?? "").includes("Projects"),
    );
    (notebookBranch?.querySelector(".notes-list-item.notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    expect(content.querySelector(".notes-preview")).toBeTruthy();

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "e", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(content.querySelector(".notes-content-input")).toBeTruthy());

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "e", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(content.querySelector(".notes-preview")).toBeTruthy());

    app?.destroy();
    document.body.dataset.activePlugin = "";
    nav.remove();
    content.remove();
  });

  it("loads the snapshot and selects a note into drafts", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    expect(store.getState().snapshot.notebooks).toHaveLength(2);
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    expect(store.getState().selectedNote?.id).toBe("note-1");
    expect(store.getState().draftTitle).toBe("Roadmap");
    expect(store.getState().draftContent).toContain("# Plan");
  });

  it("opens a note by id through the deep-link handle", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().openNote("book-1", "note-1");
    expect(store.getState().selectedNote?.id).toBe("note-1");
    expect(store.getState().draftTitle).toBe("Roadmap");
  });

  it("keeps recent notes visible across tag filters", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    expect(store.getState().recentNotes.map((note) => note.id)).toContain("note-1");
    await store.getState().applyFilter({ tag: "idea" });
    expect(store.getState().recentNotes.map((note) => note.id)).toContain("note-1");
  });

  it("pins and unpins a note for quick access", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    store.getState().togglePinned("note-1");
    expect(store.getState().pinnedNoteIds).toEqual(["note-1"]);
    await vi.waitFor(() =>
      expect(store.getState().pinnedNotes.map((note) => note.id)).toContain("note-1"),
    );
    store.getState().togglePinned("note-1");
    expect(store.getState().pinnedNoteIds).toEqual([]);
    await vi.waitFor(() => expect(store.getState().pinnedNotes).toEqual([]));
  });

  it("pins the current note from the editor title row", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-editor")).toBeTruthy(),
    );
    const pinButton = container.querySelector(
      ".notes-title-row .notes-pin-btn",
    ) as HTMLButtonElement;
    pinButton.click();
    expect(store.getState().pinnedNoteIds).toEqual(["note-1"]);
  });

  it("clears the capturing flag and surfaces a localized capture error", async () => {
    const capture = vi.fn(async () => {
      throw new Error("Page is unreachable: timeout");
    });
    const store = storeWithGateway({ capture });
    await store.getState().load();
    await expect(
      store.getState().captureUrl({
        url: "https://example.com",
        title: "",
        notebookId: "book-1",
        tags: [],
      }),
    ).rejects.toThrow();
    expect(store.getState().capturing).toBe(false);
    expect(store.getState().error).toBeTruthy();
  });

  it("notifies after a successful web capture", async () => {
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify,
    });
    await store.getState().load();
    await store.getState().captureUrl({
      url: "https://example.com",
      title: "",
      notebookId: "book-1",
      tags: [],
    });
    expect(notify).toHaveBeenCalledWith(t("Web page captured"));
  });

  it("previews a web page without saving it", async () => {
    const capturePreview = vi.fn(async () => ({
      title: "Example Domain",
      markdown: "# Example Domain",
      finalUrl: "https://example.com/",
      duplicate: false,
    }));
    const store = storeWithGateway({ capturePreview });
    await store.getState().load();
    const preview = await store.getState().capturePreviewUrl(
      "https://example.com/",
    );
    expect(preview?.title).toBe("Example Domain");
    expect(capturePreview).toHaveBeenCalledWith("programming", "ws-1", {
      url: "https://example.com/",
    });
  });

  it("surfaces a localized notebook-creation error instead of swallowing it", async () => {
    const createNotebook = vi.fn(async () => {
      throw new Error("Notes backup contains too many notes");
    });
    const store = storeWithGateway({ createNotebook });
    await store.getState().load();
    await expect(
      store.getState().createNotebook("Projects", "🚀"),
    ).rejects.toThrow();
    expect(store.getState().error).toBeTruthy();
    expect(store.getState().loading).toBe(false);
  });

  it("surfaces a localized notebook-rename error instead of swallowing it", async () => {
    const updateNotebook = vi.fn(async () => {
      throw new Error("Notebook not found");
    });
    const store = storeWithGateway({ updateNotebook });
    await store.getState().load();
    await expect(
      store.getState().updateNotebook("book-1", "Renamed", "🚀"),
    ).rejects.toThrow();
    expect(store.getState().error).toBeTruthy();
    expect(store.getState().loading).toBe(false);
  });

  it("keeps a later notebook title edit when a previous save settles", async () => {
    let finish!: () => void;
    const updateNotebook = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }))
      .mockResolvedValue(undefined);
    const store = storeWithGateway({ updateNotebook });
    await store.getState().load();
    const { getByRole, container } = render(<NotesNav store={store} />);
    const action = container.querySelector<HTMLButtonElement>('[data-notebook-id="book-1"] .notes-notebook-edit');
    if (!action) throw new Error("Expected the notebook edit button");
    fireEvent.click(action);
    const title = getByRole("textbox", { name: t("Notebook name") }) as HTMLInputElement;
    expect(document.activeElement).toBe(title);
    fireEvent.change(title, { target: { value: "First title" } });
    fireEvent.click(getByRole("button", { name: t("Save notebook") }));
    expect(updateNotebook).toHaveBeenCalledTimes(1);
    fireEvent.change(title, { target: { value: "Title still being edited" } });
    await act(async () => { finish(); });
    expect(store.getState().editingNotebookId).toBe("book-1");
    expect(title.value).toBe("Title still being edited");
    expect(document.activeElement).toBe(title);
    fireEvent.click(getByRole("button", { name: t("Save notebook") }));
    await waitFor(() => expect(store.getState().editingNotebookId).toBeNull());
    expect(updateNotebook.mock.calls.map(([, , request]) => request.title)).toEqual(["First title", "Title still being edited"]);
  });

  it("passes the parent id when re-parenting a notebook", async () => {
    const updateNotebook = vi.fn(async () => ({}));
    const store = storeWithGateway({ updateNotebook });
    await store.getState().load();
    await store.getState().updateNotebook("book-1", "Renamed", "🚀", "book-2");
    expect(updateNotebook).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      expect.objectContaining({ notebookId: "book-1", parentId: "book-2" }),
    );
  });

  it("exports a readable backup through the download hook", async () => {
    const downloadFile = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({
        exportBackup: vi.fn(async () => ({ backup: { schemaVersion: 1 } })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      downloadFile,
    });
    await store.getState().load();
    await store.getState().selectNotebook("book-1");
    await store.getState().exportBackup();
    expect(downloadFile).toHaveBeenCalledOnce();
    const [fileName, content] = downloadFile.mock.calls[0];
    expect(fileName).toBe("Projects.zicode-notes");
    expect(JSON.parse(content)).toMatchObject({ schemaVersion: 1 });
  });

  it("exports every notebook as one workspace backup through the download hook", async () => {
    const downloadFile = vi.fn();
    const exportAllBackup = vi.fn(async () => ({
      backup: { schemaVersion: 1, notebooks: [{ notebook: { id: "book-1" } }] },
    }));
    const store = createNotesStore({
      gateway: gatewayStub({ exportAllBackup }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      downloadFile,
    });
    await store.getState().exportAllBackup();
    expect(exportAllBackup).toHaveBeenCalledWith("programming", "ws-1");
    expect(downloadFile).toHaveBeenCalledOnce();
    const [fileName, content] = downloadFile.mock.calls[0];
    expect(fileName).toBe("zicode-notes-all-ws-1.zicode-notes");
    expect(JSON.parse(content).notebooks).toHaveLength(1);
  });

  it("saves pending edits before exporting a backup", async () => {
    const order: string[] = [];
    const gateway = gatewayStub({
      save: vi.fn(async (_scene: string, _workspace: string, input: Note) => {
        order.push("save");
        return { note: { ...input, title: "Saved" } };
      }),
      exportAllBackup: vi.fn(async () => {
        order.push("export");
        return { backup: { notebooks: [] } };
      }),
    });
    const store = createNotesStore({
      gateway,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      downloadFile: vi.fn(),
    });
    await store.getState().load();
    await store.getState().selectNote({ ...SNAPSHOT.notes[0], title: "Dirty" });
    store.getState().setDraft({ content: "unsaved edit" });
    expect(store.getState().dirty).toBe(true);
    await store.getState().exportAllBackup();
    expect(order).toEqual(["save", "export"]);
  });

  function notebookBackup(title: string) {
    return { schemaVersion: 1, exportedAt: "2026-12-19T00:00:00Z", notebook: { title }, notes: [], attachments: [] };
  }

  it.each([
    {}, { schemaVersion: 1, notebooks: [] }, { schemaVersion: 1, notebooks: "bad" },
    { schemaVersion: 1, notebooks: [notebookBackup("Valid"), {}] },
    { ...notebookBackup("Future"), schemaVersion: 2 },
    { ...notebookBackup("Ambiguous"), notebooks: [notebookBackup("Other")] },
  ])("rejects invalid backup envelopes before prompting (#%#)", async payload => {
    const gateway = gatewayStub();
    const confirmRestore = vi.fn(() => true);
    const store = createNotesStore({
      gateway, confirmRestore,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: async () => ({ size: 128, text: async () => JSON.stringify(payload) }) as File,
    });
    await store.getState().load();
    await store.getState().importBackup();
    expect(confirmRestore).not.toHaveBeenCalled();
    expect(gateway.importBackup).not.toHaveBeenCalled();
    expect(gateway.importAllBackup).not.toHaveBeenCalled();
    expect(store.getState().error).toBeNull();
    expect(store.getState().restoreError?.message).toBe(t("Select a supported ZiCode Notes backup with at least one notebook."));
    expect(store.getState().transferBusy).toBe(false);
  });

  it("keeps restore in the backup group, independent of the export scope, and cancels without writes", async () => {
    const gateway = gatewayStub();
    const confirmRestore = vi.fn(() => false);
    const store = createNotesStore({
      gateway, confirmRestore,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: async () => ({
        name: "spoofed-name.json", size: 128,
        text: async () => JSON.stringify({ schemaVersion: 1, notebooks: [notebookBackup("A"), notebookBackup("B")] }),
      }) as File,
    });
    await store.getState().load();
    store.setState({ selectedNotebookId: "book-1" });
    const view = render(<NotesNav store={store} />);
    fireEvent.click(view.getByText(t("Data management")));
    const summary = view.getByText(t("Backup and restore"));
    fireEvent.click(summary);
    const group = within(summary.closest("details")!);
    expect(group.getByText(t("Save backup"))).toBeTruthy();
    fireEvent.change(group.getByRole("combobox"), { target: { value: "current" } });
    expect((group.getByRole("combobox") as HTMLSelectElement).value).toBe("current");
    fireEvent.click(group.getByText(t("Restore notes from backup")));
    await waitFor(() => expect(confirmRestore).toHaveBeenCalledWith(
      t("Restore {count} notebook(s) as independent copies? Existing notebooks will not be overwritten.").replace("{count}", "2"),
    ));
    expect(store.getState().transferBusy).toBe(false);
    expect(gateway.importAllBackup).not.toHaveBeenCalled();
    expect(gateway.importBackup).not.toHaveBeenCalled();
  });

  it("imports a readable backup through the file picker", async () => {
    const importBackup = vi.fn(async () => ({ notebook: { id: "book-1", title: "Imported" } }));
    const store = createNotesStore({
      gateway: gatewayStub({ importBackup }),
      confirmRestore: () => true,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: vi.fn(
        async () =>
          ({
            size: 128,
            text: async () =>
              JSON.stringify(notebookBackup("Imported")),
          }) as unknown as File,
      ),
    });
    await store.getState().load();
    await store.getState().importBackup();
    expect(importBackup).toHaveBeenCalledOnce();
    expect(store.getState().selectedNotebookId).toBe("book-1");
    const backupArg = (importBackup.mock.calls[0] as unknown[])[2];
    expect(backupArg).toMatchObject({ schemaVersion: 1 });
  });

  it("rejects a non-object notes backup", async () => {
    const importBackup = vi.fn(async () => ({ notebook: { id: "book-1", title: "Imported" } }));
    const store = createNotesStore({
      gateway: gatewayStub({ importBackup }),
      confirmRestore: () => true,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: vi.fn(
        async () => ({ size: 16, text: async () => '"hello"' }) as unknown as File,
      ),
    });
    await store.getState().load();
    await store.getState().importBackup();
    expect(importBackup).not.toHaveBeenCalled();
    expect(store.getState().restoreError?.message).toContain("JSON");
    const view = render(<NotesNav store={store} />);
    fireEvent.click(view.getByText(t("Data management")));
    const summary = view.getByText(t("Backup and restore"));
    fireEvent.click(summary);
    const group = within(summary.closest("details")!);
    expect(group.getByRole("alert").textContent).toContain("JSON");
    expect(store.getState().error).toBeNull();
  });

  it("imports the selected JEX only after confirmation and clears a cancelled preview", async () => {
    const file = new File(["test archive"], "library.jex");
    const response = {
      digest: "reviewed-content",
      preview: [{ id: "source", title: "中文 (Imported)", noteCount: 1, attachmentCount: 1, titleExists: false }],
      warnings: [],
    };
    const importExternal = vi.fn(async (_scene: string, _workspace: string, _file: File, digest?: string) =>
      digest ? { ...response, notebooks: [{ id: "book-1", title: "中文 (Imported)" }] } : response,
    );
    const store = createNotesStore({
      gateway: gatewayStub({ importExternal }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: async () => file,
    });
    await store.getState().load();
    await store.getState().selectExternalImport();
    expect(importExternal).toHaveBeenCalledExactlyOnceWith("programming", "ws-1", file);
    expect(store.getState().externalImport?.report.preview[0].title).toBe("中文 (Imported)");
    store.getState().cancelExternalImport();
    await store.getState().commitExternalImport();
    expect(importExternal).toHaveBeenCalledTimes(1);
    await store.getState().selectExternalImport();
    await store.getState().commitExternalImport();
    expect(importExternal).toHaveBeenLastCalledWith("programming", "ws-1", file, response.digest, undefined);
    expect(store.getState().externalImport).toBeNull();
  });


  it("shows an Explorer file in the Notes content and imports only on confirmation", async () => {
    const file = new File(["test backup"], "项目资料.zicode-notes");
    const report = {
      digest: "associated-digest",
      preview: [{ id: "source", title: "项目资料 (Imported)", noteCount: 1, attachmentCount: 0, titleExists: false }],
      warnings: [],
    };
    const importExternal = vi.fn(async () => report);
    const store = storeWithGateway({ importExternal });
    await store.getState().load();
    const view = render(<NotesContent store={store} />);
    await act(() => store.getState().openAssociatedFile(file));
    const preview = await view.findByRole("region", { name: t("Notes import preview") });
    expect(preview.textContent).toContain(file.name);
    expect(importExternal).toHaveBeenCalledExactlyOnceWith("programming", "ws-1", file);
    expect(within(preview).queryByRole("combobox", { name: t("Import into notebook") })).toBeNull();

    fireEvent.click(within(preview).getByRole("button", { name: t("Import the selected notes") }));
    await waitFor(() => expect(store.getState().externalImport).toBeNull());
    expect(importExternal).toHaveBeenLastCalledWith("programming", "ws-1", file, report.digest, undefined);
  });

  it("shows both conflict reasons before sending explicit skip or copy", async () => {
    const file = new File(["archive"], "library.jex");
    const report = {
      digest: "reviewed-conflicts",
      preview: [{
        id: "source", title: "迁移 (Imported)", noteCount: 2, attachmentCount: 1, titleExists: true,
        conflicts: [
          { title: "同名", sameTitle: true, sameContent: false, existingNotebook: "迁移", existingTitle: "同名" },
          { title: "同内容", sameTitle: false, sameContent: true, existingNotebook: "迁移", existingTitle: "原件" },
        ],
      }],
      warnings: [],
    };
    const importExternal = vi.fn(async () => ({ ...report, notebooks: [], skippedNotes: 2 }));
    const store = storeWithGateway({ importExternal });
    await store.getState().load();
    const view = render(<NotesContent store={store} />);
    const open = async () => {
      await act(() => store.getState().openAssociatedFile(file));
      await view.findByRole("region", { name: t("Notes import preview") });
    };
    const preview = () => view.getByRole("region", { name: t("Notes import preview") });
    const click = (key: string) => fireEvent.click(within(preview()).getByRole("button", { name: t(key) }));

    await open();
    expect(preview().textContent).toContain(t("Same note title in this notebook"));
    expect(preview().textContent).toContain(t("Same content and linked attachments"));
    expect(preview().textContent).toContain("迁移 / 原件");
    click("Cancel");
    expect(store.getState().externalImport).toBeNull();
    expect(importExternal).toHaveBeenCalledExactlyOnceWith("programming", "ws-1", file);

    await open();
    click("Skip conflicting notes");
    await waitFor(() => expect(store.getState().externalImport).toBeNull());
    expect(importExternal).toHaveBeenLastCalledWith("programming", "ws-1", file, report.digest, undefined, "skip");

    await open();
    click("Import new copies");
    await waitFor(() => expect(store.getState().externalImport).toBeNull());
    expect(importExternal).toHaveBeenLastCalledWith("programming", "ws-1", file, report.digest, undefined);
  });


  it("selects an existing notebook for a text file only during explicit confirmation", async () => {
    const file = new File(["hello"], "project notes.Markdown");
    const report = {
      digest: "reviewed-text",
      preview: [{ id: "source", title: "project notes (Imported)", noteCount: 1, attachmentCount: 0, titleExists: false }],
      warnings: [],
      targetNotebooks: [{ id: "book-1", title: "工作笔记" }],
    };
    const importExternal = vi.fn(async () => report);
    const store = storeWithGateway({ importExternal });
    await store.getState().load();
    const view = render(<NotesContent store={store} />);
    await act(() => store.getState().openAssociatedFile(file));
    const preview = view.getByRole("region", { name: t("Notes import preview") });
    const select = within(preview).getByRole("combobox", { name: t("Import into notebook") }) as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toBe(t("Create a new notebook"));
    fireEvent.change(select, { target: { value: "book-1" } });
    expect(importExternal).toHaveBeenCalledExactlyOnceWith("programming", "ws-1", file);

    fireEvent.click(within(preview).getByRole("button", { name: t("Import the selected notes") }));
    await waitFor(() => expect(store.getState().externalImport).toBeNull());
    expect(importExternal).toHaveBeenLastCalledWith("programming", "ws-1", file, report.digest, "book-1");
  });

  it("previews a Markdown directory and confirms the same upload", async () => {
    const index = new File(["[[子目录/目标]]"], "首页.md");
    const hidden = new File(["settings"], "app.json");
    Object.defineProperty(index, "webkitRelativePath", { value: "资料/首页.md" });
    Object.defineProperty(hidden, "webkitRelativePath", { value: "资料/.obsidian/app.json" });
    const report = {
      digest: "directory-digest",
      preview: [{ id: "root", title: "资料 (Imported)", noteCount: 1, attachmentCount: 0, titleExists: false }],
      warnings: [],
    };
    const importFolder = vi.fn(async () => report);
    const store = createNotesStore({
      gateway: gatewayStub({ importFolder }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFolder: async () => [index, hidden],
    });
    await store.getState().load();
    await store.getState().selectFolderImport();
    expect(importFolder).toHaveBeenCalledExactlyOnceWith("programming", "ws-1", [index]);
    expect(store.getState().externalImport?.name).toBe("资料");
    await store.getState().commitExternalImport();
    expect(importFolder).toHaveBeenLastCalledWith("programming", "ws-1", [index], report.digest);
    expect(store.getState().externalImport).toBeNull();
  });

  it("imports every notebook from a workspace backup bundle", async () => {
    const importAllBackup = vi.fn(async () => ({
      notebooks: [
        { id: "book-1", title: "Alpha (Imported)" },
        { id: "book-2", title: "Beta (Imported)" },
      ],
    }));
    const store = createNotesStore({
      gateway: gatewayStub({ importAllBackup }),
      confirmRestore: () => true,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      chooseFile: vi.fn(
        async () =>
          ({
            size: 128,
            text: async () =>
              JSON.stringify({
                schemaVersion: 1,
                notebooks: [notebookBackup("Alpha")],
              }),
          }) as unknown as File,
      ),
    });
    await store.getState().load();
    await store.getState().importBackup();
    expect(importAllBackup).toHaveBeenCalledOnce();
    expect(store.getState().selectedNotebookId).toBe("book-1");
    const backupArg = (importAllBackup.mock.calls[0] as unknown[])[2];
    expect(backupArg).toMatchObject({ schemaVersion: 1, notebooks: expect.any(Array) });
  });

  it("creates a new note and marks it for editing", async () => {
    const create = vi.fn(async () => ({ note: { ...NOTE, id: "new-note", title: "Untitled note", content: "", tags: [] } }));
    const store = storeWithGateway({ create });
    await store.getState().load();
    await store.getState().newNote();
    expect(store.getState().selectedNote?.title).toBe("Untitled note");
    expect(store.getState().dirty).toBe(false);
  });

  it("clears tag/web-clip/search filters when creating a note so the editor stays open", async () => {
    const create = vi.fn(async () => ({ note: { ...NOTE, id: "new-note", title: "Untitled note", content: "", tags: [] } }));
    const store = storeWithGateway({ create });
    await store.getState().load();
    await store.getState().applyFilter({ tag: "idea" });
    expect(store.getState().selectedTag).toBe("idea");
    await store.getState().newNote();
    expect(store.getState().selectedTag).toBeNull();
    expect(store.getState().sourceOnly).toBe(false);
    expect(store.getState().query).toBe("");
    expect(store.getState().selectedNote?.title).toBe("Untitled note");
  });

  it("duplicates the current note with a copy suffix and keeps its content", async () => {
    const create = vi.fn(async () => ({
      note: { ...NOTE, id: "note-9", title: "Roadmap (副本)" },
    }));
    const list = vi.fn(async () => ({
      snapshot: {
        ...SNAPSHOT,
        notes: [
          ...SNAPSHOT.notes,
          { id: "note-9", notebookId: "book-1", title: "Roadmap (副本)" },
        ],
      },
    }));
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({ create, list }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().duplicateNote();
    expect(create).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      "book-1",
      expect.objectContaining({
        title: "Roadmap (副本)",
        content: "# Plan\n\nSafe content",
        tags: ["plugin"],
        icon: "📝",
      }),
    );
    expect(store.getState().selectedNote?.id).toBe("note-9");
    expect(notify).toHaveBeenCalledWith(t("Note duplicated"));
  });

  it("copies the live markdown to the clipboard", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().copyNote();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("# Plan\n\nSafe content"),
    );
    expect(String(writeText.mock.calls[0][0])).toContain('title: "Roadmap"');
    expect(notify).toHaveBeenCalledWith(t("Copied"));
  });

  it("deletes a notebook after confirmation and reloads", async () => {
    const deleteNotebook = vi.fn(async () => ({ deleted: true }));
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({ deleteNotebook }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify,
      confirmDelete: () => true,
    });
    await store.getState().load();
    await store.getState().deleteNotebook("book-1");
    expect(deleteNotebook).toHaveBeenCalledWith("programming", "ws-1", "book-1");
    expect(notify).toHaveBeenCalledWith("笔记本已移入回收站，可在回收站恢复。");
  });

  it("skips deletion when the confirmation is declined", async () => {
    const deleteNotebook = vi.fn(async () => ({ deleted: true }));
    const store = createNotesStore({
      gateway: gatewayStub({ deleteNotebook }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      confirmDelete: () => false,
    });
    await store.getState().load();
    await store.getState().deleteNotebook("book-1");
    expect(deleteNotebook).not.toHaveBeenCalled();
  });

  it("awaits an async confirmation before deleting a notebook", async () => {
    const deleteNotebook = vi.fn(async () => ({ deleted: true }));
    const store = createNotesStore({
      gateway: gatewayStub({ deleteNotebook }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      confirmDelete: async () => false,
    });
    await store.getState().load();
    await store.getState().deleteNotebook("book-1");
    expect(deleteNotebook).not.toHaveBeenCalled();

    const accepting = createNotesStore({
      gateway: gatewayStub({ deleteNotebook }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
      confirmDelete: async () => true,
    });
    await accepting.getState().load();
    await accepting.getState().deleteNotebook("book-1");
    expect(deleteNotebook).toHaveBeenCalledWith("programming", "ws-1", "book-1");
  });

  it("saves the editor draft through the gateway", async () => {
    const save = vi.fn(async (_sceneId: string, _workspaceId: string, note: Note) => ({
      note: { ...note, id: "note-1" },
    }));
    const store = storeWithGateway({ save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ title: "Renamed", content: "New body" });
    expect(store.getState().dirty).toBe(true);
    await store.getState().saveEditor();
    expect(save).toHaveBeenCalled();
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().saveState).toBe("saved");
  });

  it("notifies only on manual save, not on autosave", async () => {
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);

    store.getState().setDraft({ content: "Silent autosave" });
    await store.getState().saveEditor(true);
    expect(notify).not.toHaveBeenCalledWith(t("Note saved"));

    store.getState().setDraft({ content: "Manual save" });
    await store.getState().saveEditor();
    expect(notify).toHaveBeenCalledWith(t("Note saved"));
  });

  it("flushes a pending autosave when the window loses focus", async () => {
    const save = vi.fn(async (_sceneId: string, _workspaceId: string, note: Note) => ({
      note: { ...note, id: "note-1" },
    }));
    const store = storeWithGateway({ save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    render(<NotesContent store={store} />);
    store.getState().setDraft({ content: "Draft before blur" });
    expect(store.getState().dirty).toBe(true);

    window.dispatchEvent(new Event("blur"));
    await waitFor(() => expect(save).toHaveBeenCalled());
  });

  it("auto-titles an untitled note from its first content line", async () => {
    const save = vi.fn(async (_sceneId: string, _workspaceId: string, note: Note) => ({
      note: { ...note, id: "note-1" },
    }));
    const store = storeWithGateway({ save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({
      title: t("Untitled note"),
      content: "First line\nSecond line",
    });
    await store.getState().saveEditor();
    expect(save).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      expect.objectContaining({ title: "First line" }),
    );
    expect(store.getState().draftTitle).toBe("First line");
  });

  it("tracks unsaved, saving, and saved states in the editor", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    expect(store.getState().saveState).toBe("idle");
    store.getState().setDraft({ title: "Renamed" });
    expect(store.getState().saveState).toBe("dirty");
    await store.getState().saveEditor();
    expect(store.getState().saveState).toBe("saved");
  });

  it("keeps the draft dirty and identifies a failed save", async () => {
    const save = vi.fn(async () => {
      throw new Error("save failed");
    });
    const store = storeWithGateway({ save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ title: "Renamed" });
    await store.getState().saveEditor();
    expect(store.getState().saveState).toBe("failed");
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().error).toBeTruthy();
  });

  it("captures a chat exchange into a conversation note", async () => {
    const create: NotesGatewayLike["create"] = vi.fn(async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, notebookId, id: "note-chat", content: input.content!.replaceAll("\n", "\r\n") },
    }));
    const store = storeWithGateway({ create });
    await store.getState().load();
    const note = await store.getState().captureChatExchange({ question: "Q?", answer: "A!" });
    expect(note.id).toBe("note-chat");
    expect(store.getState().selectedNote).toBe(note);
    expect(create).toHaveBeenCalled();
    expect(store.getState().snapshot.tags).toContain("chat");
  });

  it.each(["tag", "transfer", "notebook form"])("keeps the current view during a chat save with a pending %s", async kind => {
    const store = storeWithGateway({ create: async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, notebookId, id: "note-chat" },
    }) });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const commit = vi.fn(() => true);
    if (kind === "tag") store.setState({ pendingTag: { invalid: false, commit } });
    if (kind === "transfer") store.setState({ transferBusy: true });
    if (kind === "notebook form") await store.getState().startNewNotebook();
    const mode = store.getState().mode;
    expect((await store.getState().captureChatExchange({ answer: "Sample" })).id).toBe("note-chat");
    expect(store.getState()).toMatchObject({ mode, selectedNote: NOTE, draftContent: NOTE.content });
    expect(commit).not.toHaveBeenCalled();
  });

  it("does not create a conversation notebook when the initial list fails", async () => {
    const createNotebook = vi.fn(), create = vi.fn();
    const store = storeWithGateway({ list: async () => { throw Error("Offline"); }, createNotebook, create });
    await expect(store.getState().captureChatExchange({ answer: "Sample" })).rejects.toThrow();
    expect(createNotebook).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("coalesces chat refreshes behind an initial list and keeps the foreground result", async () => {
    let finish!: (value: { snapshot: NotesSnapshot }) => void;
    const list = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue({ snapshot: SNAPSHOT });
    const store = storeWithGateway({ list, create: async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, notebookId, id: input.title },
    }) });
    const loading = store.getState().load();
    await store.getState().captureChatExchange({ answer: "First" });
    await store.getState().captureChatExchange({ answer: "Second" });
    expect(store.getState()).toMatchObject({ loading: true, selectedNote: null });
    expect(list).toHaveBeenCalledTimes(3);
    finish({ snapshot: SNAPSHOT });
    await loading;
    await waitFor(() => expect(store.getState().loading).toBe(false));
    expect(list).toHaveBeenCalledTimes(4);
  });

  it("drops a deferred chat refresh on workspace change", async () => {
    const target = { workspaceId: "here" };
    const gateway = gatewayStub({ create: async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, notebookId, id: "note-chat" },
    }) });
    const store = createNotesStore({ gateway, getTarget: () => target });
    await store.getState().load();
    store.setState({ transferBusy: true });
    await store.getState().captureChatExchange({ answer: "Sample" });
    target.workspaceId = "there";
    await store.getState().setTarget();
    expect(gateway.list).toHaveBeenCalledTimes(2);
    expect(store.getState().selectedNote).toBeNull();
  });

  it("keeps a sync panel opened while saving a conversation", async () => {
    let resume!: () => void;
    const pending = new Promise<void>(resolve => { resume = resolve; });
    const store = storeWithGateway({ create: async (_, __, notebookId, input) => {
      await pending;
      return { note: { ...NOTE, ...input, notebookId, id: "note-chat" } };
    } });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const capture = store.getState().captureChatExchange({ answer: "Sample" });
    await store.getState().openSyncSettings();
    resume();
    expect((await capture).id).toBe("note-chat");
    expect(store.getState()).toMatchObject({ mode: "sync-settings", selectedNote: NOTE, draftContent: NOTE.content });
  });

  it.each(["notebook", "body", "id"])("does not announce a chat save with an invalid %s receipt", async field => {
    const notify = vi.fn();
    const gateway = gatewayStub({ create: async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, id: field === "id" ? " " : "note-chat",
        notebookId: field === "notebook" ? "other" : notebookId,
        content: field === "body" ? "cut short" : input.content! },
    }) });
    const store = createNotesStore({ gateway, notify });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await expect(store.getState().captureChatExchange({ answer: "Sample" })).rejects.toThrow(
      t("The save result is uncertain. Check the destination notebook before retrying."),
    );
    expect(notify).not.toHaveBeenCalled();
    expect(store.getState().selectedNote).toBe(NOTE);
  });

  it("downloads the current note as Markdown", async () => {
    const downloadFile = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify: vi.fn(),
      downloadFile,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().downloadNote();

    expect(downloadFile).toHaveBeenCalledWith(
      "Roadmap.md",
      expect.stringContaining('title: "Roadmap"'),
      "text/markdown",
    );
  });

  it("downloads the live draft even when it has unsaved changes", async () => {
    const downloadFile = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub(),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify: vi.fn(),
      downloadFile,
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ title: "Draft title", content: "Draft body" });
    await store.getState().downloadNote();

    expect(downloadFile).toHaveBeenCalledWith(
      "Draft title.md",
      expect.stringContaining("Draft body"),
      "text/markdown",
    );
  });

  it("does not download an empty note", async () => {
    const downloadFile = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({
        get: vi.fn(async () => ({ note: { ...NOTE, content: "" } })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      getProject: () => ({ id: "ws-1", path: "C:/work", name: "work" }),
      notify: vi.fn(),
      downloadFile,
    });
    await store.getState().load();
    await store.getState().selectNote({ ...SNAPSHOT.notes[0] });
    await store.getState().downloadNote();
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("moves a note to another notebook", async () => {
    const moveNote = vi.fn(async () => ({}));
    const store = storeWithGateway({ moveNote });
    await store.getState().load();
    await store.getState().moveNoteTo("book-1", "note-1", "book-2");
    expect(moveNote).toHaveBeenCalledWith(
      "programming",
      "ws-1",
      expect.objectContaining({ targetNotebookId: "book-2" }),
    );
  });
});

describe("notes React components", () => {
  it("renders the notebook tree, tags, and data management sections", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    render(<NotesNav store={store} />);
    await waitFor(() => expect(document.querySelector(".notes-notebook-branch")).toBeTruthy());
    expect(document.querySelector(".notes-notebook-title")?.textContent).toBe("Projects");
    expect(document.querySelectorAll(".notes-nav-button").length).toBeGreaterThan(0);
    expect(document.querySelector(".notes-search-input")).toBeTruthy();
  });

  it("renders the note editor after selecting a note", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);
    expect(document.querySelector(".notes-editor")).toBeTruthy();
    expect((document.querySelector(".notes-title-input") as HTMLInputElement).value).toBe(
      "Roadmap",
    );
    expect(document.querySelector(".notes-content-input")).toBeTruthy();
    expect(document.querySelectorAll(".notes-tag-chip").length).toBe(1);
    expect(document.querySelector(".notes-editor-stats")?.textContent).toContain(
      String(NOTE.content.length),
    );
  });

  it("clears all tags with the clear-all action", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);
    expect(document.querySelectorAll(".notes-tag-chip").length).toBe(1);
    const clearAll = document.querySelector(
      ".notes-tag-clear-all",
    ) as HTMLButtonElement;
    expect(clearAll).toBeTruthy();
    clearAll.click();
    await waitFor(() =>
      expect(document.querySelectorAll(".notes-tag-chip").length).toBe(0),
    );
    expect(document.querySelector(".notes-tag-clear-all")).toBeNull();
  });

  it("does not add a tag while an IME composition is in progress", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-tag-input")).toBeTruthy(),
    );
    const input = container.querySelector(
      ".notes-tag-input",
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "测试");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(store.getState().draftTags).toEqual(["plugin"]);
  });

  it("keeps less-used actions in More and attachment with the document tools", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);

    const moreButton = await waitFor(
      () => document.querySelector(".notes-more-btn") as HTMLButtonElement,
    );
    expect(moreButton.getAttribute("aria-expanded")).toBe("false");
    expect(moreButton.getAttribute("aria-haspopup")).toBe("menu");
    expect(moreButton.getAttribute("title")).toBe(t("More actions"));
    expect(document.querySelector(".notes-more-menu")).toBeNull();
    expect(document.querySelector(".notes-editor-actions .notes-attach")).toBeNull();
    expect(document.querySelector(".notes-document-tools .notes-attach")).toBeTruthy();

    moreButton.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeTruthy(),
    );
    expect(
      document.querySelector(".notes-more-menu")?.getAttribute("role"),
    ).toBe("menu");
    expect(
      document
        .querySelector(".notes-more-menu .notes-download-note")
        ?.getAttribute("role"),
    ).toBe("menuitem");
    expect(document.querySelector(".notes-more-menu .notes-attach")).toBeNull();
    expect(document.querySelector(".notes-more-menu .notes-delete")).toBeNull();

    moreButton.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeNull(),
    );
  });

  it("focuses the more menu and restores focus to its trigger", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);

    const moreButton = await waitFor(
      () => document.querySelector(".notes-more-btn") as HTMLButtonElement,
    );
    moreButton.focus();
    moreButton.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(document.activeElement?.matches(".notes-more-menu button")).toBe(
        true,
      ),
    );

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeNull(),
    );
    expect(document.activeElement).toBe(moreButton);
  });

  it("traps Tab focus within the More menu", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);

    const moreButton = await waitFor(
      () => document.querySelector(".notes-more-btn") as HTMLButtonElement,
    );
    moreButton.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeTruthy(),
    );
    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".notes-more-menu button:not([disabled])",
      ),
    );
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    last.focus();
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(document.activeElement).toBe(first));

    first.focus();
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(last));
  });

  it("navigates the More menu with arrow keys", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);

    const moreButton = await waitFor(
      () => document.querySelector(".notes-more-btn") as HTMLButtonElement,
    );
    moreButton.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-more-menu")).toBeTruthy(),
    );
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".notes-more-menu button:not([disabled])",
      ),
    );
    buttons[0].focus();
    document.querySelector(".notes-more-menu")?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(buttons[1]));

    document.querySelector(".notes-more-menu")?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowUp",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(buttons[0]));
  });

  it("focuses and selects the title when a new note is created", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.setState({ preview: false, focusTitleOnNextRender: true });
    render(<NotesContent store={store} />);
    const titleInput = document.querySelector(".notes-title-input") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(titleInput));
  });

  it.each([
    ["trash", ".notes-nav-button", "Trash", "trash", null],
    ["cloud sync", ".notes-nav-button", "Notes cloud sync", "sync-settings", null],
    ["new notebook", ".notes-new-notebook", "New notebook", "new-notebook", null],
    ["new sub-notebook", '[data-notebook-id="book-2"] > summary .notes-notebook-new-sub', null, "new-notebook", "book-2"],
  ] as const)("keeps the editor visible while saving before opening %s", async (_entry, selector, label, mode, parentId) => {
    let failSave!: (error: Error) => void;
    const pending = new Promise<{ note: Note }>((_resolve, reject) => {
      failSave = reject;
    });
    const save = vi.fn<NotesGatewayLike["save"]>()
      .mockReturnValueOnce(pending)
      .mockImplementation(async (_scene, _workspace, note) => ({ note }));
    const store = storeWithGateway({ save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    store.getState().setDraft({ content: "Do not hide this local draft" });
    store.getState().cancelAutosave();
    const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
    const input = container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    const button = Array.from(container.querySelectorAll<HTMLButtonElement>(selector))
      .find(candidate => !label || (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === t(label))!;

    fireEvent.click(button);
    expect(container.querySelector(".notes-content-input")).toBe(input);
    expect(store.getState().mode).toBe("library");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    await act(async () => failSave(Error("Local storage unavailable")));
    await waitFor(() => expect(store.getState().error?.message).toBe("Local storage unavailable"));
    expect(container.querySelector(".notes-content-input")).toBe(input);
    expect(input.value).toBe("Do not hide this local draft");

    fireEvent.click(button);
    await waitFor(() => expect(store.getState()).toMatchObject({ mode, newNotebookParentId: parentId, dirty: false }));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("focuses the new title without replacing the open editor", async () => {
    const store = storeWithGateway({
      create: async (_scene, _workspace, notebookId, fields) => ({
        note: { ...NOTE, ...fields, id: "new-note", notebookId },
      }),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
    const title = container.querySelector<HTMLInputElement>(".notes-title-input")!;
    container.querySelector("textarea")?.focus();

    const create = container.querySelector<HTMLButtonElement>(
      '[data-notebook-id="book-1"] > summary .notes-notebook-new-note',
    )!;
    fireEvent.click(create);

    await waitFor(() => expect(title.value).toBe(t("Untitled note")));
    expect(container.querySelector(".notes-title-input")).toBe(title);
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.selectionStart).toBe(0);
    expect(title.selectionEnd).toBe(title.value.length);
  });

  it.each([".notes-notebook-new-note", ".notes-notebook-capture"])(
    "keeps the active notebook when saving before %s fails",
    async (action) => {
      const save = vi.fn<NotesGatewayLike["save"]>().mockRejectedValueOnce(Error("Local notes unavailable"));
      const create = vi.fn<NotesGatewayLike["create"]>(async (_scene, _workspace, notebookId, fields) => ({
        note: { ...NOTE, ...fields, id: "new-note", notebookId },
      }));
      const store = storeWithGateway({ save, create });
      await store.getState().load();
      await store.getState().selectNote(SNAPSHOT.notes[0]);
      store.getState().setPreview(false);
      store.getState().setDraft({ content: "Unsaved edits stay here" });
      store.getState().cancelAutosave();
      const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
      const button = container.querySelector<HTMLButtonElement>(`[data-notebook-id="book-2"] ${action}`)!;
      fireEvent.click(button);

      await waitFor(() => expect(save).toHaveBeenCalledOnce());
      await waitFor(() => expect(store.getState().error?.message).toContain("Local notes unavailable"));
      expect(store.getState()).toMatchObject({
        dirty: true,
        mode: "library",
        selectedNotebookId: "book-1",
        selectedNote: { id: "note-1", notebookId: "book-1" },
        draftContent: "Unsaved edits stay here",
      });
      expect(create).not.toHaveBeenCalled();

      save.mockImplementationOnce(async (_scene, _workspace, note) => ({ note }));
      fireEvent.click(button);
      await waitFor(() => expect(store.getState().selectedNotebookId).toBe("book-2"));
      if (action === ".notes-notebook-capture") {
        expect(store.getState().mode).toBe("capture");
        expect(create).not.toHaveBeenCalled();
      } else {
        expect(store.getState().selectedNote).toMatchObject({ id: "new-note", notebookId: "book-2" });
        expect(create).toHaveBeenCalledWith(
          "programming", "ws-1", "book-2", expect.objectContaining({ content: "" }),
        );
      }
    },
  );

  it("checks the title limit in Unicode code points without clipping the input", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    render(<NotesContent store={store} />);
    const titleInput = document.querySelector(
      ".notes-title-input",
    ) as HTMLInputElement;
    expect(titleInput.hasAttribute("maxlength")).toBe(false);
    const title = "湖".repeat(199) + "🌻";
    fireEvent.change(titleInput, { target: { value: title } });
    expect(titleInput.getAttribute("aria-invalid")).not.toBe("true");
    fireEvent.change(titleInput, { target: { value: title + "雨" } });
    expect(titleInput.value).toBe(title + "雨");
    expect(titleInput.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(titleInput.getAttribute("aria-describedby")!)?.textContent).toContain("200");
    store.getState().destroy();
  });

  it("switches to preview mode and renders markdown", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(true);
    render(<NotesContent store={store} />);
    expect(document.querySelector(".notes-preview")).toBeTruthy();
  });

  it("keeps preview selection and attachment focus when the notebook list refreshes", async () => {
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\nReading selection\n\n[[Later]]\n\n[report](/attachments/note-1/00000000-0000-0000-0000-000000000000.pdf)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container, getByRole } = render(<NotesContent store={store} />);
    const preview = container.querySelector(".notes-preview")!;
    const attachment = getByRole("link", { name: "report" });
    const reference = getByRole("link", { name: "Later" });
    expect(reference.classList.contains("notes-wikilink-unresolved")).toBe(true);

    attachment.focus();
    const text = preview.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, "Reading".length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    act(() => {
      store.setState({
        snapshot: {
          ...SNAPSHOT,
          notes: [
            ...SNAPSHOT.notes,
            { id: "note-2", notebookId: NOTE.notebookId, title: "Later", updatedAt: "" },
          ],
        },
      });
    });

    expect(getByRole("link", { name: "report" })).toBe(attachment);
    expect(document.activeElement).toBe(attachment);
    expect(selection.toString()).toBe("Reading");
    expect(getByRole("link", { name: "Later" })).toBe(reference);
    expect(reference.classList.contains("notes-wikilink-unresolved")).toBe(false);
    expect(reference.hasAttribute("title")).toBe(false);
  });

  it("shows an empty-state hint when previewing a blank note", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "" });
    store.getState().setPreview(true);
    render(<NotesContent store={store} />);
    expect(document.querySelector(".notes-preview-empty")).toBeTruthy();
  });

  it("disables Discuss-in-Chat for an empty note", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "" });
    store.getState().setPreview(false);
    render(<NotesContent store={store} />);
    const discuss = document.querySelector(".notes-use-in-chat") as HTMLButtonElement;
    expect(discuss.disabled).toBe(true);
    expect(discuss.title).toBe(t("The input is empty or incomplete."));
  });

  it("labels Discuss-in-Chat as a selection when text is selected", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    store.getState().setDraft({ content: "alpha beta" });
    render(<NotesContent store={store} />);
    const textarea = await waitFor(
      () =>
        document.querySelector(".notes-content-input") as HTMLTextAreaElement,
    );
    textarea.focus();
    textarea.setSelectionRange(0, 5);
    document.dispatchEvent(new Event("selectionchange"));
    await waitFor(() => {
      const discuss = document.querySelector(
        ".notes-use-in-chat",
      ) as HTMLButtonElement;
      expect(discuss.getAttribute("aria-label")).toContain(t("Discuss selection"));
    });
  });

  it("preserves unsaved edits when toggling to preview", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setPreview(false);
    store.getState().setDraft({ content: "EDITED before preview" });
    expect(store.getState().dirty).toBe(true);

    store.getState().setPreview(true);

    expect(store.getState().draftContent).toBe("EDITED before preview");
    expect(store.getState().dirty).toBe(true);
  });

  it("updates the preview outline from the editor and keeps its collapse state", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const view = render(<NotesContent store={store} />);
    fireEvent.click(await view.findByRole("button", { name: `${t("Expand outline")} (1)` }));
    expect(await view.findByRole("button", { name: "Plan" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: `${t("Collapse outline")} (1)` }));
    fireEvent.click(view.getByRole("button", { name: `${t("Source code")} (Ctrl+E)` }));
    expect(view.queryByRole("navigation", { name: t("Outline") })).toBeNull();

    const editor = view.getByRole("textbox", { name: t("Note content") });
    const draft = "# Revised plan\n\nNew local text.\n\n## Approval";
    fireEvent.change(editor, { target: { value: draft } });
    fireEvent.click(view.getByRole("button", { name: `${t("Preview")} (Ctrl+E)` }));

    const toggle = await view.findByRole("button", { name: `${t("Expand outline")} (2)` });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByRole("button", { name: "Revised plan" })).toBeNull();
    fireEvent.click(toggle);
    expect(view.getByRole("button", { name: "Revised plan" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Approval" })).toBeTruthy();
    expect(store.getState().draftContent).toBe(draft);
  });

  it("opens the image lightbox from an inline note image in preview", async () => {
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\n![shot](/attachments/note-1/00000000-0000-0000-0000-000000000000.png)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const image = await waitFor(
      () => container.querySelector("img.inline-image") as HTMLImageElement,
    );
    image.click();
    await waitFor(() =>
      expect(
        document.querySelector(".image-lightbox-overlay")?.classList.contains("open"),
      ).toBe(true),
    );
    (document.querySelector(".image-lightbox-close") as HTMLButtonElement).click();
  });

  it("renders non-image attachments as preview/download chips", async () => {
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\n[report](/attachments/note-1/00000000-0000-0000-0000-000000000000.pdf)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const link = await waitFor(
      () => container.querySelector("a.notes-attachment-link") as HTMLAnchorElement,
    );
    expect(link.getAttribute("data-attachment-view")).toBe("1");
    expect(link.getAttribute("data-attachment-kind")).toBe("pdf");
    expect(link.querySelector(".notes-attachment-icon")?.textContent).toBe("📕");
    expect(link.querySelector(".notes-attachment-label")?.textContent).toBe("report");

    link.click();
    await waitFor(() =>
      expect(
        document.querySelector(".attachment-viewer-overlay")?.classList.contains("open"),
      ).toBe(true),
    );
    expect(
      document.querySelector(".attachment-viewer-name")?.textContent,
    ).toBe("report");
    expect(
      (document.querySelector(".attachment-viewer-open") as HTMLButtonElement).hidden,
    ).toBe(false);
    (document.querySelector(".attachment-viewer-close") as HTMLButtonElement).click();
  });

  it("previews a text attachment in-app and hides the open-in-tab action", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => "# Readme\n\nAttached text",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\n[readme](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const link = await waitFor(
      () => container.querySelector("a.notes-attachment-link") as HTMLAnchorElement,
    );
    expect(link.getAttribute("data-attachment-kind")).toBe("txt");
    expect(link.querySelector(".notes-attachment-icon")?.textContent).toBe("📄");

    link.click();
    await waitFor(() =>
      expect(
        document.querySelector(".attachment-viewer-content")?.textContent,
      ).toBe("# Readme\n\nAttached text"),
    );
    expect(
      (document.querySelector(".attachment-viewer-open") as HTMLButtonElement).hidden,
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/attachments/x"),
    );
    (document.querySelector(".attachment-viewer-close") as HTMLButtonElement).click();
  });

  it("opens a binary attachment through the authenticated fetch", async () => {
    const hostFetchMock = vi.fn(async () =>
      new Response(new Blob(["%PDF-1.4"]), { status: 200 }),
    );
    vi.stubGlobal("__zicodeHostFetch", hostFetchMock);
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\n[report](/attachments/note-1/00000000-0000-0000-0000-000000000000.pdf)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const link = await waitFor(
      () => container.querySelector("a.notes-attachment-link") as HTMLAnchorElement,
    );
    link.click();
    const openBtn = await waitFor(
      () => document.querySelector(".attachment-viewer-open") as HTMLButtonElement,
    );
    vi.stubGlobal("open", vi.fn());
    openBtn.click();
    await waitFor(() =>
      expect(hostFetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/attachments/x"),
      ),
    );
    (document.querySelector(".attachment-viewer-close") as HTMLButtonElement).click();
  });

  it("ignores a stale text fetch after opening a newer attachment", async () => {
    const pendingResolvers: Array<(value: unknown) => void> = [];
    const fetchMock = vi.fn((_url: string) => {
      if (fetchMock.mock.calls.length === 1) {
        return new Promise((resolve) => pendingResolvers.push(resolve));
      }
      return Promise.resolve({ ok: true, text: async () => "new content" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const store = storeWithGateway({
      get: vi.fn(async () => ({
        note: {
          ...NOTE,
          content:
            "# Plan\n\n[a](/attachments/note-1/00000000-0000-0000-0000-000000000000.txt)\n\n[b](/attachments/note-1/00000000-0000-0000-0000-000000000001.txt)",
        },
      })),
    });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const links = await waitFor(() => {
      const items = Array.from(
        container.querySelectorAll("a.notes-attachment-link"),
      ) as HTMLAnchorElement[];
      if (items.length !== 2) throw new Error("attachments not rendered");
      return items;
    });
    expect(links).toHaveLength(2);

    // Open the first (slow) attachment, close it, then open the second (fast).
    links[0].click();
    await waitFor(() =>
      expect(
        document.querySelector(".attachment-viewer-overlay")?.classList.contains("open"),
      ).toBe(true),
    );
    (document.querySelector(".attachment-viewer-close") as HTMLButtonElement).click();
    links[1].click();
    await waitFor(() =>
      expect(
        document.querySelector(".attachment-viewer-content")?.textContent,
      ).toBe("new content"),
    );

    // Let the stale fetch resolve; it must not overwrite the newer preview.
    pendingResolvers[0]?.({ ok: true, text: async () => "old content" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      document.querySelector(".attachment-viewer-content")?.textContent,
    ).toBe("new content");
  });

  it("shows the last-edited date for a note with a timestamp", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-editor")).toBeTruthy(),
    );
    expect(container.querySelector(".notes-edited-at")?.textContent).toContain(
      t("Last edited"),
    );
  });

  it("selects notes and moves them through the batch bar", async () => {
    const moveNote = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        _payload: {
          notebookId: string;
          noteId: string;
          targetNotebookId: string;
          expectedVersion?: number;
        },
      ) => ({}),
    );
    const store = storeWithGateway({ moveNote });
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() => expect(container.querySelector(".notes-list-item")).toBeTruthy());

    (container.querySelector(".notes-select-mode") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-select-check")).toBeTruthy(),
    );
    (container.querySelector(".notes-list-item") as HTMLElement).click();
    await waitFor(() => expect(container.querySelector(".notes-batch-bar")).toBeTruthy());
    expect(container.textContent).toContain(t("Selected"));

    (container.querySelector(".notes-batch-bar .ui-button") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-batch-move-item")).toBeTruthy(),
    );
    const target = [...container.querySelectorAll(".notes-batch-move-item")].find((button) =>
      (button.textContent ?? "").includes("Journal"),
    ) as HTMLButtonElement;
    target.click();
    await waitFor(() => expect(moveNote).toHaveBeenCalled());
    expect(moveNote.mock.calls[0][2]).toMatchObject({
      noteId: "note-1",
      targetNotebookId: "book-2",
    });
    expect(store.getState().selectMode).toBe(false);
  });

  it("moves every selected note to the target notebook", async () => {
    const moveNote = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        _payload: {
          notebookId: string;
          noteId: string;
          targetNotebookId: string;
          expectedVersion?: number;
        },
      ) => ({}),
    );
    const store = createNotesStore({
      gateway: gatewayStub({
        moveNote,
        list: vi.fn(async () => ({
          snapshot: {
            notebooks: SNAPSHOT.notebooks,
            notes: [
              SNAPSHOT.notes[0],
              {
                id: "note-2",
                notebookId: "book-1",
                title: "Second",
                updatedAt: "2026-07-31T08:00:00Z",
              },
            ],
            tags: SNAPSHOT.tags,
          },
        })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    await store.getState().load();
    store.getState().toggleSelectMode();
    store.getState().toggleNoteSelected({ id: "note-1", notebookId: "book-1" });
    store.getState().toggleNoteSelected({ id: "note-2", notebookId: "book-1" });
    await store.getState().moveSelectedNotes("book-2");
    expect(moveNote).toHaveBeenCalledTimes(2);
    expect(moveNote.mock.calls[0][2]).toMatchObject({
      noteId: "note-1",
      targetNotebookId: "book-2",
    });
    expect(moveNote.mock.calls[1][2]).toMatchObject({
      noteId: "note-2",
      targetNotebookId: "book-2",
    });
    expect(store.getState().selectMode).toBe(false);
    expect(store.getState().selectedNoteIds).toEqual([]);
  });

  it("keeps moving remaining notes when one move fails", async () => {
    const moveNote = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        params: { noteId: string },
      ) => {
        if (params.noteId === "note-2") throw new Error("move failed");
        return {};
      },
    );
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({
        moveNote,
        list: vi.fn(async () => ({
          snapshot: {
            notebooks: SNAPSHOT.notebooks,
            notes: [
              SNAPSHOT.notes[0],
              {
                id: "note-2",
                notebookId: "book-1",
                title: "Second",
                updatedAt: "2026-07-31T08:00:00Z",
              },
            ],
            tags: SNAPSHOT.tags,
          },
        })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify,
    });
    await store.getState().load();
    store.getState().toggleSelectMode();
    store.getState().toggleNoteSelected({ id: "note-1", notebookId: "book-1" });
    store.getState().toggleNoteSelected({ id: "note-2", notebookId: "book-1" });
    await store.getState().moveSelectedNotes("book-2");
    expect(moveNote).toHaveBeenCalledTimes(2);
    expect(store.getState().selectMode).toBe(true);
    expect(store.getState().selectedNoteIds).toEqual([referenceKey({ id: "note-2", notebookId: "book-1" })]);
    expect(notify).toHaveBeenCalled();
    expect(store.getState().error?.message).toBe("move failed");
  });

  it("deletes every selected note into the trash", async () => {
    const del = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        _note: { id: string; notebookId: string; version?: string | number },
      ) => ({}),
    );
    const listTrash = vi.fn(async () => ({ trash: [] }));
    const store = createNotesStore({
      gateway: gatewayStub({
        delete: del,
        listTrash,
        list: vi.fn(async () => ({
          snapshot: {
            notebooks: SNAPSHOT.notebooks,
            notes: [
              SNAPSHOT.notes[0],
              {
                id: "note-2",
                notebookId: "book-1",
                title: "Second",
                updatedAt: "2026-07-31T08:00:00Z",
              },
            ],
            tags: SNAPSHOT.tags,
          },
        })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify: vi.fn(),
    });
    await store.getState().load();
    store.getState().toggleSelectMode();
    store.getState().toggleNoteSelected({ id: "note-1", notebookId: "book-1" });
    store.getState().toggleNoteSelected({ id: "note-2", notebookId: "book-1" });
    await store.getState().deleteSelectedNotes();
    expect(del).toHaveBeenCalledTimes(2);
    expect(del.mock.calls[0][2]).toMatchObject({ id: "note-1" });
    expect(del.mock.calls[1][2]).toMatchObject({ id: "note-2" });
    expect(store.getState().selectMode).toBe(false);
    expect(store.getState().selectedNoteIds).toEqual([]);
    expect(listTrash).toHaveBeenCalled();
  });

  it("keeps deleting remaining notes when one delete fails", async () => {
    const del = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        note: { id: string; notebookId: string; version?: string | number },
      ) => {
        if (note.id === "note-2") throw new Error("delete failed");
        return {};
      },
    );
    const listTrash = vi.fn(async () => ({ trash: [] }));
    const notify = vi.fn();
    const store = createNotesStore({
      gateway: gatewayStub({
        delete: del,
        listTrash,
        list: vi.fn(async () => ({
          snapshot: {
            notebooks: SNAPSHOT.notebooks,
            notes: [
              SNAPSHOT.notes[0],
              {
                id: "note-2",
                notebookId: "book-1",
                title: "Second",
                updatedAt: "2026-07-31T08:00:00Z",
              },
            ],
            tags: SNAPSHOT.tags,
          },
        })),
      }),
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      notify,
    });
    await store.getState().load();
    store.getState().toggleSelectMode();
    store.getState().toggleNoteSelected({ id: "note-1", notebookId: "book-1" });
    store.getState().toggleNoteSelected({ id: "note-2", notebookId: "book-1" });
    await store.getState().deleteSelectedNotes();
    expect(del).toHaveBeenCalledTimes(2);
    expect(store.getState().selectMode).toBe(true);
    expect(store.getState().selectedNoteIds).toEqual([referenceKey({ id: "note-2", notebookId: "book-1" })]);
    expect(notify).toHaveBeenCalled();
    expect(store.getState().error?.message).toBe("delete failed");
  });

  it("deletes selected notes to trash with confirmation", async () => {
    const del = vi.fn(
      async (
        _sceneId: string,
        _workspaceId: string,
        _note: { id: string; notebookId: string; version?: string | number },
      ) => ({}),
    );
    const store = storeWithGateway({ delete: del });
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() => expect(container.querySelector(".notes-list-item")).toBeTruthy());

    (container.querySelector(".notes-select-mode") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-select-check")).toBeTruthy(),
    );
    (container.querySelector(".notes-list-item") as HTMLElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-batch-delete")).toBeTruthy(),
    );
    const deleteBtn = container.querySelector(".notes-batch-delete") as HTMLButtonElement;
    expect(deleteBtn.textContent).toContain(t("Delete selected"));
    deleteBtn.click();
    await waitFor(() =>
      expect(container.querySelector(".notes-batch-delete")?.textContent).toContain(
        t("Confirm delete selected"),
      ),
    );
    (container.querySelector(".notes-batch-delete") as HTMLButtonElement).click();
    await waitFor(() => expect(del).toHaveBeenCalled());
    expect(del.mock.calls[0][2]).toMatchObject({ id: "note-1" });
    expect(store.getState().selectMode).toBe(false);
  });

  it("closes the move-to-notebook popover with Escape", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    const moveBtn = container.querySelector(".notes-manage-btn") as HTMLButtonElement | null;
    expect(moveBtn).toBeTruthy();
    moveBtn?.click();
    await waitFor(() => expect(document.querySelector(".notes-manage-popover")).toBeTruthy());
    const moveAction = Array.from(document.querySelectorAll<HTMLButtonElement>(".notes-manage-popover button")).find(button => button.textContent === t("Move to notebook"));
    moveAction?.click();
    await waitFor(() => expect(document.querySelector(".notes-move-popover")).toBeTruthy());

    const shellKey = vi.fn();
    document.addEventListener("keydown", shellKey);
    try {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(document.querySelector(".notes-move-popover")).toBeNull());
      expect(shellKey).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", shellKey);
    }
  });

  it("moves focus into the move popover and restores it on close", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    const moveBtn = container.querySelector(
      ".notes-manage-btn",
    ) as HTMLButtonElement | null;
    expect(moveBtn).toBeTruthy();
    moveBtn?.focus();
    moveBtn?.click();
    await waitFor(() => expect(document.querySelector(".notes-manage-popover")).toBeTruthy());
    const moveAction = Array.from(document.querySelectorAll<HTMLButtonElement>(".notes-manage-popover button")).find(button => button.textContent === t("Move to notebook"));
    moveAction?.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-move-popover")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(document.activeElement?.matches(".notes-move-popover-item")).toBe(
        true,
      ),
    );

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() =>
      expect(document.querySelector(".notes-move-popover")).toBeNull(),
    );
    expect(document.activeElement).toBe(moveBtn);
  });

  it("traps Tab focus within the move popover", async () => {
    const store = storeWithGateway({
      list: vi.fn(async () => ({
        snapshot: {
          notebooks: [
            { id: "book-1", title: "Projects", icon: "🚀", noteCount: 1 },
            { id: "book-2", title: "Journal" },
            { id: "book-3", title: "Archive" },
          ],
          notes: [{ ...SNAPSHOT.notes[0], notebookId: "book-1" }],
          tags: [],
        },
      })),
    });
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    const moveBtn = container.querySelector(
      ".notes-manage-btn",
    ) as HTMLButtonElement | null;
    expect(moveBtn).toBeTruthy();
    moveBtn?.click();
    await waitFor(() => expect(document.querySelector(".notes-manage-popover")).toBeTruthy());
    const moveAction = Array.from(document.querySelectorAll<HTMLButtonElement>(".notes-manage-popover button")).find(button => button.textContent === t("Move to notebook"));
    moveAction?.click();
    await waitFor(() =>
      expect(document.querySelector(".notes-move-popover")).toBeTruthy(),
    );
    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".notes-move-popover-item:not([disabled])",
      ),
    );
    expect(buttons.length).toBe(2);
    const first = buttons[0];
    const last = buttons[1];

    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    await waitFor(() => expect(document.activeElement).toBe(first));

    first.focus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    await waitFor(() => expect(document.activeElement).toBe(last));
  });

  it("returns focus to the icon input when the emoji picker closes", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const iconInput = container.querySelector(
      ".notes-icon-input",
    ) as HTMLInputElement | null;
    expect(iconInput).toBeTruthy();
    expect(iconInput?.getAttribute("aria-haspopup")).toBe("dialog");
    iconInput?.focus();
    await waitFor(() =>
      expect(document.querySelector(".notes-emoji-picker")).toBeTruthy(),
    );
    expect(iconInput?.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect(document.activeElement?.matches(".notes-emoji-cell")).toBe(true),
    );

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await waitFor(() =>
      expect(document.querySelector(".notes-emoji-picker")).toBeNull(),
    );
    expect(document.activeElement).toBe(iconInput);
  });

  it("traps Tab focus within the emoji picker", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const { container } = render(<NotesContent store={store} />);
    const iconInput = container.querySelector(
      ".notes-icon-input",
    ) as HTMLInputElement | null;
    iconInput?.focus();
    await waitFor(() =>
      expect(document.querySelector(".notes-emoji-picker")).toBeTruthy(),
    );
    const focusables = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.notes-emoji-picker button:not([disabled]):not([tabindex="-1"])',
      ),
    );
    expect(focusables.length).toBeGreaterThan(1);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(document.activeElement).toBe(first));

    first.focus();
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(last));
  });

  it("offers a refresh action when a note has a version conflict", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.setState({
      dirty: true,
      editorConflict: new Error("conflict"),
    });
    const reloadSpy = vi.spyOn(store.getState(), "reloadConflictedNote");
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-error-banner")).toBeTruthy(),
    );
    const refresh = container.querySelector(
      ".notes-error-banner button",
    ) as HTMLButtonElement | null;
    expect(refresh).toBeTruthy();
    refresh?.click();
    expect(reloadSpy).toHaveBeenCalled();
  });

  it("keeps nested note action buttons independent from the row Enter handler", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const selectSpy = vi.spyOn(store.getState(), "selectNote");
    const { container } = render(<NotesNav store={store} />);
    const pinButton = container.querySelector(
      ".notes-tree-note .notes-pin-btn",
    ) as HTMLButtonElement | null;
    expect(pinButton).toBeTruthy();
    pinButton?.focus();
    pinButton?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(selectSpy).not.toHaveBeenCalled();
    selectSpy.mockRestore();
  });

  it("keeps the results pin button independent from the result row Enter handler", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    await store.getState().applyFilter({ tag: "plugin" });
    const selectSpy = vi.spyOn(store.getState(), "selectNote");
    const { container } = render(<NotesContent store={store} />);
    const pinButton = container.querySelector(
      ".notes-result-item .notes-pin-btn",
    ) as HTMLButtonElement | null;
    expect(pinButton).toBeTruthy();
    pinButton?.focus();
    pinButton?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(selectSpy).not.toHaveBeenCalled();
    selectSpy.mockRestore();
  });

  it("toggles a note selection with the keyboard in select mode", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const selectSpy = vi.spyOn(store.getState(), "selectNote");
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-list-item")).toBeTruthy(),
    );
    (container.querySelector(".notes-select-mode") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-select-check")).toBeTruthy(),
    );
    const item = container.querySelector(
      ".notes-list-item",
    ) as HTMLElement;
    item.focus();
    item.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(selectSpy).not.toHaveBeenCalled();
    expect(store.getState().selectedNoteIds).toContain(referenceKey({ id: "note-1", notebookId: "book-1" }));
    selectSpy.mockRestore();
  });

  it("exposes the selection state with aria-pressed in select mode", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    const { container } = render(<NotesNav store={store} />);
    await waitFor(() =>
      expect(container.querySelector(".notes-list-item")).toBeTruthy(),
    );
    (container.querySelector(".notes-select-mode") as HTMLButtonElement).click();
    await waitFor(() =>
      expect(container.querySelector(".notes-select-check")).toBeTruthy(),
    );
    const item = container.querySelector(
      ".notes-list-item",
    ) as HTMLElement;
    expect(item.getAttribute("aria-pressed")).toBe("false");
    item.focus();
    item.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitFor(() =>
      expect(item.getAttribute("aria-pressed")).toBe("true"),
    );
  });

  it("navigates filtered results with arrow keys", async () => {
    const store = storeWithGateway({
      list: vi.fn(async () => ({
        snapshot: {
          notebooks: [{ id: "book-1", title: "Projects" }],
          notes: [
            { id: "note-1", notebookId: "book-1", title: "Alpha", updatedAt: "2026-01-01T00:00:00Z" },
            { id: "note-2", notebookId: "book-1", title: "Beta", updatedAt: "2026-01-02T00:00:00Z" },
          ],
          tags: ["plugin"],
        },
      })),
    });
    await store.getState().load();
    await store.getState().applyFilter({ tag: "plugin" });
    const { container } = render(<NotesContent store={store} />);
    await waitFor(() =>
      expect(container.querySelectorAll(".notes-result-item")).toHaveLength(2),
    );
    const first = container.querySelector(
      ".notes-result-item",
    ) as HTMLElement;
    first.focus();
    first.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.activeElement?.textContent).toContain("Beta");
  });

  it("renders the empty library when no notebook exists", async () => {
    const store = createNotesStore({
      gateway: gatewayStub({
        list: vi.fn(async () => ({ snapshot: { notebooks: [], notes: [], tags: [] } })),
      }),
    });
    await store.getState().load();
    render(<NotesContent store={store} />);
    expect(document.querySelector(".notes-state-panel")).toBeTruthy();
    expect(document.body.textContent).toContain(t("Your local Notes library"));
    expect(document.querySelector(".notes-empty-quickstart")).toBeTruthy();
    expect(document.body.textContent).toContain(t("Quick start"));
  });

  it("hides the first-run quick start when notebooks already exist", async () => {
    const store = storeWithGateway();
    await store.getState().load();
    render(<NotesContent store={store} />);
    expect(document.querySelector(".notes-empty-library")).toBeTruthy();
    expect(document.body.textContent).toContain(t("Recently edited"));
    expect(document.querySelector(".notes-recent-list strong")?.textContent).toBe("Roadmap");
    expect(document.querySelector("[data-first-run-guide]")).toBeNull();
    expect(document.querySelector(".notes-empty-quickstart")).toBeNull();
  });

  it("offers a retry action when loading the trash fails", async () => {
    const store = storeWithGateway({ listTrash: vi.fn(async () => { throw new Error("failed to load"); }) });
    await store.getState().load();
    store.setState({ mode: "trash", trashError: "failed to load" });
    const loadTrash = vi.spyOn(store.getState(), "loadTrash");
    render(<NotesContent store={store} />);
    await waitFor(() => expect(document.querySelector(".notes-error-banner")).toBeTruthy());
    const banner = document.querySelector(".notes-error-banner");
    expect(banner).toBeTruthy();
    const retry = banner?.querySelector("button") as HTMLButtonElement;
    expect(retry).toBeTruthy();
    retry.click();
    expect(loadTrash).toHaveBeenCalled();
  });
});

describe("sync changes to open notes", () => {
  it("checks native deadlines on return and reconnect without overlapping or replaying missed pulses", async () => {
    const target = { workspaceId: "resume", sceneId: "programming" };
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    let finish!: () => void;
    const invoke = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }))
      .mockResolvedValue({ running: false });
    const changed = () => document.dispatchEvent(new Event("visibilitychange"));
    const reconnect = () => window.dispatchEvent(new Event("online"));
    const app = setupNotesApp({ gateway: gatewayStub({}), getTarget: () => target, invoke });
    try {
      changed();
      expect(invoke).not.toHaveBeenCalled();
      visibility.mockReturnValue("visible");
      changed();
      reconnect();
      expect(invoke).toHaveBeenCalledOnce();
      expect(invoke).toHaveBeenCalledWith("notes_sync_task", { request: { kind: "tick", ...target } });
      finish();
      await Promise.resolve();
      reconnect();
      expect(invoke).toHaveBeenCalledTimes(2);
    } finally {
      app?.destroy();
      visibility.mockRestore();
    }
    await Promise.resolve();
    changed();
    reconnect();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("pulses only the active scope, drops stale replies and stops on disposal", async () => {
    vi.useFakeTimers();
    let target = { workspaceId: "ws-1", sceneId: "programming" };
    let reply!: (value: unknown) => void;
    const invoke = vi.fn().mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }))
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValue({ running: true });
    const event = vi.fn();
    window.addEventListener("notes-sync-running", event);
    const app = setupNotesApp({ gateway: gatewayStub({}), getTarget: () => target, invoke });
    try {
      await vi.advanceTimersByTimeAsync(60_000);
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith("notes_sync_task", { request: { kind: "tick", ...target } });
      target = { workspaceId: "ws-2", sceneId: "writing" };
      reply({ running: true });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(event).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(invoke).toHaveBeenCalledTimes(3);
      expect(invoke).toHaveBeenLastCalledWith("notes_sync_task", { request: { kind: "tick", ...target } });
      expect(event).toHaveBeenCalledOnce();
      expect(event.mock.calls[0][0].detail).toEqual(target);
    } finally {
      app?.destroy();
      window.removeEventListener("notes-sync-running", event);
      const count = invoke.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      vi.useRealTimers();
      expect(invoke).toHaveBeenCalledTimes(count);
    }
  });

  it("refreshes a clean open editor from local storage without saving", async () => {
    let saved: Note = { ...NOTE, content: "Original local content", version: 1 };
    const save = vi.fn(async () => ({ note: saved }));
    const gateway = gatewayStub({
      list: vi.fn(async () => ({ snapshot: { ...SNAPSHOT, notes: [{ ...saved }] } })),
      get: vi.fn(async () => ({ note: { ...saved } })),
      save,
    });
    let nativeChange: ((workspaceId: unknown) => void) | undefined;
    const unlisten = vi.fn();
    const app = setupNotesApp({
      gateway,
      getTarget: () => ({ sceneId: "programming", workspaceId: "ws-1" }),
      listenToSyncChanges: async (onChange) => {
        nativeChange = onChange;
        return unlisten;
      },
    });
    const content = document.createElement("div");
    document.body.append(content);
    app?.renderContent(content);
    await app?.openNote("book-1", "note-1");
    await waitFor(() => expect(content.textContent).toContain("Original local content"));
    saved = { ...saved, content: "Updated local content", version: 2 };
    notifyNotesSyncLocalChange("ws-1");
    await waitFor(() => expect(content.textContent).toContain("Updated local content"));

    saved = { ...saved, content: "Synced from another device", version: 3 };
    const readsBefore = vi.mocked(gateway.list).mock.calls.length;
    expect(nativeChange).toBeTypeOf("function");
    nativeChange?.("different-workspace");
    nativeChange?.({ workspaceId: "ws-1" });
    expect(gateway.list).toHaveBeenCalledTimes(readsBefore);

    nativeChange?.("ws-1");
    await waitFor(() => expect(content.textContent).toContain("Synced from another device"));
    expect(save).not.toHaveBeenCalled();
    app?.destroy();
    expect(unlisten).toHaveBeenCalledOnce();
    const readsAfter = vi.mocked(gateway.list).mock.calls.length;
    nativeChange?.("ws-1");
    expect(gateway.list).toHaveBeenCalledTimes(readsAfter);
    content.remove();
  });
});
describe("sync refresh editor race protection", () => {
  it.each(["import", "sync"] as const)("does not cancel the %s reread when a conversation arrives", async source => {
    let finish!: (result: { note: Note }) => void;
    const get = vi.fn().mockResolvedValueOnce({ note: NOTE })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const list = vi.fn(async () => ({ snapshot: SNAPSHOT }));
    const store = storeWithGateway({ get, list, create: async (_, __, notebookId, input) => ({
      note: { ...NOTE, ...input, notebookId, id: "note-chat" },
    }) });
    await store.getState().load();
    await store.getState().selectNote(NOTE);
    store.setState({ transferBusy: source === "import" });
    const reading = store.getState().load({ refreshOpenNote: source === "import" ? "import" : true });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await store.getState().captureChatExchange({ answer: "Sample" });
    expect(list).toHaveBeenCalledTimes(2);
    finish({ note: { ...NOTE, content: "Updated", version: 2 } });
    await reading;
    store.setState({ transferBusy: false });
    expect(store.getState()).toMatchObject({ selectedNote: { id: NOTE.id, version: 2 }, draftContent: "Updated" });
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("preserves typing during the post-import reread", async () => {
    const report = { digest: "batch", preview: [], warnings: [], updates: { matched: 1, ambiguous: false } };
    let finish!: (result: { note: Note }) => void;
    const get = vi.fn().mockResolvedValueOnce({ note: NOTE })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const save = vi.fn();
    const store = storeWithGateway({ get, save, importExternal: async () => report });
    await store.getState().load();
    await store.getState().selectNote(NOTE);
    await store.getState().openAssociatedFile(new File(["new"], "Map.md"));
    const importing = store.getState().commitExternalImport(undefined, "overwrite");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(store.getState().transferBusy).toBe(true);
    store.getState().setDraft({ content: "New typing" });
    store.getState().cancelAutosave();
    finish({ note: { ...NOTE, content: "Imported", version: 2 } });
    await importing;
    expect(store.getState()).toMatchObject({ dirty: true, draftContent: "New typing", transferBusy: false });
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["finish", "switch", "destroy"])("defers repeated host changes during a transfer until %s", async action => {
    const target = { sceneId: "programming", workspaceId: "transfer-sync" };
    let finish!: () => void;
    const get = vi.fn(async () => ({ note: NOTE }));
    const gateway = gatewayStub({
      get,
      importExternal: () => new Promise(resolve => {
        finish = () => resolve({ digest: "batch", preview: [], warnings: [] });
      }),
    });
    const app = setupNotesApp({ gateway, getTarget: () => target })!;
    try {
      await app.openNote(NOTE.notebookId, NOTE.id);
      const pending = app.openAssociatedFile(new File(["body"], "sample.md"));
      const reads = vi.mocked(gateway.list).mock.calls.length;
      notifyNotesSyncLocalChange(target.workspaceId);
      notifyNotesSyncLocalChange(target.workspaceId);
      expect(gateway.list).toHaveBeenCalledTimes(reads);
      if (action === "switch") {
        target.workspaceId = "another";
        await app.setTarget();
      }
      if (action === "destroy") app.destroy();
      finish();
      await pending;
      if (action === "finish") await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
      expect(get).toHaveBeenCalledTimes(action === "finish" ? 2 : 1);
      expect(gateway.list).toHaveBeenCalledTimes(reads + (action === "destroy" ? 0 : 1));
      expect(gateway.save).not.toHaveBeenCalled();
    } finally { app.destroy(); }
  });

  it("preserves an existing unsaved draft without fetching or saving the note", async () => {
    const getNote = vi.fn(async () => ({ note: { ...NOTE } }));
    const save = vi.fn(async () => ({ note: NOTE }));
    const store = storeWithGateway({ get: getNote, save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    store.getState().setDraft({ content: "Unsaved draft" });
    store.getState().cancelAutosave();
    await store.getState().load({ preserveSelection: true, refreshOpenNote: true });
    expect(store.getState().draftContent).toBe("Unsaved draft");
    expect(getNote).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it("preserves typing while the local reread is pending", async () => {
    let finish!: (value: { note: Note }) => void;
    const getNote = vi.fn()
      .mockResolvedValueOnce({ note: { ...NOTE } })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const save = vi.fn(async () => ({ note: NOTE }));
    const store = storeWithGateway({ get: getNote, save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const refresh = store.getState().load({ preserveSelection: true, refreshOpenNote: true });
    await waitFor(() => expect(getNote).toHaveBeenCalledTimes(2));
    store.getState().setDraft({ content: "Typed during refresh" });
    store.getState().cancelAutosave();
    finish({ note: { ...NOTE, content: "Synced content" } });
    await refresh;
    expect(store.getState().draftContent).toBe("Typed during refresh");
    expect(save).not.toHaveBeenCalled();
  });
});
describe("sync refresh scope protection", () => {
  it.each([
    { notebookId: "book-2" },
    { notebookId: "book-2", previousNotebookIds: ["another"] },
    { notebookId: "book-2", previousNotebookIds: "book-1" },
    { notebookId: "", previousNotebookIds: ["book-1"] },
    { id: "other-note", previousNotebookIds: ["book-1"] },
  ])("rejects an unverified refresh without replacing the open editor: %j", async identity => {
    const unrelated = { ...NOTE, ...identity, title: "Other copy", content: "Unrelated", tags: ["other"] };
    const get = vi.fn().mockResolvedValueOnce({ note: NOTE }).mockResolvedValueOnce({ note: unrelated })
      .mockResolvedValueOnce({ note: { ...NOTE, content: "Verified update", version: 2 } });
    const save = vi.fn();
    const store = storeWithGateway({ get, save });
    try {
      await store.getState().load();
      await store.getState().selectNote(SNAPSHOT.notes[0]);
      await store.getState().load({ refreshOpenNote: true });
      expect(store.getState().selectedNote).toBe(NOTE);
      expect(store.getState()).toMatchObject({
        selectedNotebookId: NOTE.notebookId, draftTitle: NOTE.title, draftContent: NOTE.content, draftTags: NOTE.tags, dirty: false,
      });
      expect(store.getState().error?.message).toBe(t("Could not identify this note safely. Open it from its current notebook."));
      await store.getState().load({ refreshOpenNote: true });
      expect(store.getState()).toMatchObject({ error: null, draftContent: "Verified update", selectedNote: { version: 2 } });
      expect(save).not.toHaveBeenCalled();
    } finally { store.getState().destroy(); }
  });

  it("follows the current location of a clean moved note returned by the Host", async () => {
    const moved = { ...NOTE, notebookId: "moved-book", previousNotebookIds: ["earlier", NOTE.notebookId], content: "Saved in the new notebook" };
    const getNote = vi.fn().mockResolvedValueOnce({ note: NOTE }).mockResolvedValueOnce({ note: moved });
    const store = storeWithGateway({ get: getNote });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().load({ refreshOpenNote: true });
    expect(store.getState().selectedNote).toEqual(moved);
    expect(store.getState().selectedNotebookId).toBe("moved-book");
    expect(store.getState().draftContent).toBe(moved.content);
  });

  it("closes the clean editor only when the Host confirms the note is missing", async () => {
    const getNote = vi.fn().mockResolvedValueOnce({ note: NOTE })
      .mockRejectedValueOnce(Object.assign(new Error("Note does not exist"), { code: "note_not_found" }));
    const save = vi.fn(async () => ({ note: NOTE }));
    const store = storeWithGateway({ get: getNote, save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().load({ refreshOpenNote: true });
    expect(store.getState().selectedNote).toBeNull();
    expect(store.getState().draftContent).toBe("");
    expect(save).not.toHaveBeenCalled();
  });
  it("ignores a pending local reread after switching workspace", async () => {
    let target = { sceneId: "programming", workspaceId: "ws-1" };
    let finish!: (value: { note: Note }) => void;
    const getNote = vi.fn()
      .mockResolvedValueOnce({ note: { ...NOTE } })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const store = createNotesStore({ gateway: gatewayStub({ get: getNote }), getTarget: () => target });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    const refresh = store.getState().load({ preserveSelection: true, refreshOpenNote: true });
    await waitFor(() => expect(getNote).toHaveBeenCalledTimes(2));
    target = { sceneId: "programming", workspaceId: "ws-2" };
    await store.getState().setTarget();
    finish({ note: { ...NOTE, content: "Wrong workspace content" } });
    await refresh;
    expect(store.getState().draftContent).not.toBe("Wrong workspace content");
  });

  it("keeps the original editor and reports a failed local reread", async () => {
    const getNote = vi.fn()
      .mockResolvedValueOnce({ note: { ...NOTE } })
      .mockRejectedValueOnce(new Error("Synthetic local read failure"));
    const save = vi.fn(async () => ({ note: NOTE }));
    const store = storeWithGateway({ get: getNote, save });
    await store.getState().load();
    await store.getState().selectNote(SNAPSHOT.notes[0]);
    await store.getState().load({ preserveSelection: true, refreshOpenNote: true });
    expect(store.getState().draftContent).toBe(NOTE.content);
    expect(store.getState().error?.message).toContain("Synthetic local read failure");
    expect(save).not.toHaveBeenCalled();
  });
});

it("keeps the editor node, selection, scroll and focus when the plugin shell renders the same content again", async () => {
  const app = setupNotesApp({
    gateway: gatewayStub(),
    getTarget: () => ({ sceneId: "programming", workspaceId: "owned-1291" }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  try {
    await act(async () => {
      app?.renderContent(container);
      await app?.openNote(NOTE.notebookId, NOTE.id);
    });
    fireEvent.click(container.querySelector(".notes-edit-tab") as HTMLButtonElement);
    const textarea = container.querySelector<HTMLTextAreaElement>(".notes-content-input");
    if (!textarea) throw Error("Missing note editor");
    textarea.focus();
    textarea.setSelectionRange(2, 6, "backward");
    textarea.scrollTop = 28;
    await act(async () => { app?.renderContent(container); });
    expect(container.querySelector(".notes-content-input")).toBe(textarea);
    expect(document.activeElement).toBe(textarea);
    expect([textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection, textarea.scrollTop]).toEqual([2, 6, "backward", 28]);
  } finally {
    await act(async () => { app?.destroy(); });
    container.remove();
  }
});
