import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { expect, it, vi } from "vitest";
import * as notes from "../src/notes-view";
import shell from "../index.html?raw";

it("mounts the standalone editor without desktop sync and keeps both panes on language changes", async () => {
  const read = vi.fn(async () => new Response('{"status":"unavailable"}'));
  vi.stubGlobal("fetch", read);
  const listen = vi.spyOn(window, "addEventListener");
  const setup = vi.spyOn(notes, "setupNotesApp");
  const original = { url: location.href, state: history.state, lang: document.documentElement.lang, locale: getLocale() };
  history.replaceState({ page: 4 }, "", "?view=wide&lang=zh-CN#notes");
  const narrow = Object.assign(new EventTarget(), { matches: false });
  const dark = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", (query: string) => query.includes("max-width") ? narrow : dark);
  document.body.innerHTML = new DOMParser().parseFromString(shell, "text/html").body.innerHTML;
  const header = document.querySelector<HTMLElement>("#shell")!;
  const settings = () => within(header).queryAllByRole("button", { name: /^Studio (设置|settings)$/ })
    .map(button => button.textContent);
  const sidebar = document.querySelector<HTMLElement>("#directory")!;
  const toggle = document.querySelector<HTMLButtonElement>("#toggle-directory")!;
  const theme = document.querySelector<HTMLButtonElement>("#toggle-theme")!;
  let dispose: (() => void) | undefined;
  const link = document.querySelector<HTMLAnchorElement>("#language")!;
  try {
    await act(async () => {
      const main = await import("./main");
      dispose = main.dispose;
      await main.ready;
    });
    expect(settings()).toEqual(["Studio 设置"]);
    const app = setup.mock.results[0].value.view as notes.NotesViewHandle;
    await waitFor(() => expect(document.querySelector(".notes-notebook-title")).toBeTruthy());
    await act(() => app.newNote());
    const management = Array.from(document.querySelectorAll("#directory summary")).find(item => item.textContent === "数据管理")!;
    fireEvent.click(management);
    const section = management.closest("details")!;
    expect(section.open).toBe(true);
    const title = document.querySelector<HTMLInputElement>(".notes-title-input")!;
    const body = document.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    fireEvent.change(title, { target: { value: "Settings" } });
    fireEvent.change(body, { target: { value: "明日清单 · Copy" } });
    body.setSelectionRange(2, 4);
    expect(sidebar.hidden).toBe(false);
    narrow.matches = true;
    narrow.dispatchEvent(new Event("change"));
    expect(sidebar.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    const search = sidebar.querySelector("input")!;
    search.focus();
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(sidebar.hidden).toBe(false);
    fireEvent.keyDown(sidebar, { key: "Escape" });
    expect(sidebar.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    fireEvent.click(theme);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    for (const locale of ["en", "zh-CN", "en", "zh-CN"]) {
      const zh = locale === "zh-CN";
      expect(fireEvent.click(link)).toBe(false);
      expect(document.documentElement.lang).toBe(locale);
      expect(settings()).toEqual([zh ? "Studio 设置" : "Studio settings"]);
      expect(read).toHaveBeenCalledOnce();
      expect(toggle.title).toBe(zh ? "显示目录" : "Show sidebar");
      expect(theme.title).toBe(zh ? "切换到浅色" : "Switch to light mode");
      expect(document.querySelector("#mode")?.textContent).toContain(zh ? "样例" : "Sample");
      expect(location.search).toBe("?view=wide&lang=" + locale);
      expect(location.hash).toBe("#notes");
      expect(history.state).toEqual({ page: 4 });
      expect(link.textContent).toBe(zh ? "English" : "简体中文");
      expect(document.querySelector("#mode")?.textContent).toContain(zh ? "内存模式" : "Memory");
      expect(document.querySelector("#directory input")?.getAttribute("placeholder")).toBe(zh ? "搜索笔记" : "Search notes");
      expect(section.open).toBe(true);
      expect(management.textContent).toBe(zh ? "数据管理" : "Data management");
      expect(document.querySelector(".notes-content-input")).toBe(body);
      expect(body.getAttribute("aria-label")).toBe(zh ? "笔记内容" : "Note content");
      expect(title.value).toBe("Settings");
      expect(body.value).toBe("明日清单 · Copy");
      expect([body.selectionStart, body.selectionEnd]).toEqual([2, 4]);
    }
    narrow.matches = false;
    narrow.dispatchEvent(new Event("change"));
    expect(sidebar.hidden).toBe(false);
    expect(section.open).toBe(true);
    fireEvent.click(theme);
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(setup).toHaveBeenCalledOnce();
    expect(listen.mock.calls.map(([name]) => name)).not.toContain("zicode:notes-sync-local-change");
  } finally {
    await act(async () => { dispose?.(); });
    vi.unstubAllGlobals();
    setup.mockRestore();
    listen.mockRestore();
    history.replaceState(original.state, "", original.url);
    document.documentElement.lang = original.lang;
    setLocale(original.locale);
    document.body.replaceChildren();
    delete document.body.dataset.activePlugin;
  }
  window.dispatchEvent(new Event("zicode:locale-changed"));
  expect(settings()).toEqual([]);
  expect(document.documentElement.style.colorScheme).toBe("");
  narrow.matches = true;
  narrow.dispatchEvent(new Event("change"));
  fireEvent.click(toggle);
  expect(sidebar.hidden).toBe(false);
});

it("does not mount after disposal while settings are still loading", async () => {
  vi.resetModules();
  let release!: (response: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>(resolve => { release = resolve; }));
  try {
    const main = await import("./main");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    main.dispose();
    release(new Response(null, { status: 404 }));
    await main.ready;
    expect(document.body.dataset.activePlugin).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
