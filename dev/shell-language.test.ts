import { act, fireEvent, waitFor } from "@testing-library/react";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { expect, it, vi } from "vitest";
import * as notes from "../src";

it("switches both standalone panes in place and keeps the current editor", async () => {
  const setup = vi.spyOn(notes, "setupNotesApp");
  const original = { url: location.href, state: history.state, lang: document.documentElement.lang, locale: getLocale() };
  history.replaceState({ page: 4 }, "", "?view=wide&lang=zh-CN#notes");
  document.body.innerHTML = `
    <header id="shell"><span id="mode"></span><a id="language"></a><div id="page-header-actions"></div></header>
    <aside id="directory"></aside><main id="app"></main>`;
  const link = document.querySelector<HTMLAnchorElement>("#language")!;
  try {
    await act(async () => { await import("./main"); });
    const app = setup.mock.results[0].value as notes.NotesAppHandle;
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
    for (const locale of ["en", "zh-CN"]) {
      const zh = locale === "zh-CN";
      expect(fireEvent.click(link)).toBe(false);
      expect(document.documentElement.lang).toBe(locale);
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
    expect(setup).toHaveBeenCalledOnce();
  } finally {
    await act(async () => { setup.mock.results[0]?.value?.destroy(); });
    setup.mockRestore();
    history.replaceState(original.state, "", original.url);
    document.documentElement.lang = original.lang;
    setLocale(original.locale);
    document.body.replaceChildren();
    delete document.body.dataset.activePlugin;
  }
});
