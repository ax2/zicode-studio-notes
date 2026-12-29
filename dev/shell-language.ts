import { getLocale, setLocale } from "@zicode/studio-sdk";

export function setupShellLanguage(native: boolean, locale?: string) {
  const link = document.querySelector<HTMLAnchorElement>("#language")!;
  const mode = document.querySelector<HTMLElement>("#mode")!;

  function nextUrl() {
    const url = new URL(location.href);
    url.searchParams.set("lang", getLocale() === "en" ? "zh-CN" : "en");
    return url;
  }

  function update() {
    const zh = (new URLSearchParams(location.search).get("lang") ?? locale) !== "en";
    setLocale(zh ? "zh-CN" : "en");
    document.documentElement.lang = getLocale();
    link.href = nextUrl().href;
    link.lang = link.hreflang = zh ? "en" : "zh-CN";
    link.textContent = zh ? "English" : "简体中文";
    if (native) {
      mode.textContent = zh ? "样例 · 本地 SQLite" : "Sample · Local SQLite";
    } else {
      const storage = document.createElement("span");
      storage.textContent = zh ? "内存模式 · " : "Memory · ";
      mode.replaceChildren(zh ? "样例 · " : "Sample · ", storage, zh ? "刷新重置" : "Resets on reload");
    }
    mode.title = mode.textContent ?? "";
  }

  function switchLanguage(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // A full navigation would discard the in-memory library and the current draft.
    event.preventDefault();
    history.replaceState(history.state, "", nextUrl());
    update();
    window.dispatchEvent(new Event("zicode:locale-changed"));
  }

  update();
  link.addEventListener("click", switchLanguage);
  return () => link.removeEventListener("click", switchLanguage);
}
