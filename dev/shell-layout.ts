import { getLocale, isImeComposing } from "@zicode/studio-sdk";

export function setupShellLayout() {
  const toggle = document.querySelector<HTMLButtonElement>("#toggle-directory")!;
  const theme = document.querySelector<HTMLButtonElement>("#toggle-theme")!;
  const directory = document.querySelector<HTMLElement>("#directory")!;
  const narrow = window.matchMedia("(max-width: 720px)");
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const originalScheme = root.style.colorScheme;
  const originalHidden = directory.hidden;

  function dark() {
    return root.style.colorScheme ? root.style.colorScheme === "dark" : system.matches;
  }

  function update() {
    const zh = getLocale() === "zh-CN";
    toggle.setAttribute("aria-expanded", String(!directory.hidden));
    toggle.title = directory.hidden ? (zh ? "显示目录" : "Show sidebar") : (zh ? "收起目录" : "Hide sidebar");
    toggle.setAttribute("aria-label", toggle.title);
    directory.setAttribute("aria-label", zh ? "笔记目录" : "Notes sidebar");
    theme.title = dark() ? (zh ? "切换到浅色" : "Switch to light mode") : (zh ? "切换到深色" : "Switch to dark mode");
    theme.setAttribute("aria-label", theme.title);
    theme.dataset.dark = String(dark());
  }

  function setDirectory(open: boolean) {
    if (!open && directory.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    directory.hidden = !open;
    update();
  }

  function toggleTheme() {
    root.style.colorScheme = dark() ? "light" : "dark";
    update();
  }
  function toggleDirectory() { setDirectory(!!directory.hidden); }
  function resize() { setDirectory(!narrow.matches); }
  function dismiss(event: KeyboardEvent) {
    if (narrow.matches && event.key === "Escape" && !event.defaultPrevented && !isImeComposing(event)) {
      setDirectory(false);
    }
  }

  resize();
  toggle.addEventListener("click", toggleDirectory);
  theme.addEventListener("click", toggleTheme);
  directory.addEventListener("keydown", dismiss);
  narrow.addEventListener("change", resize);
  system.addEventListener("change", update);
  window.addEventListener("zicode:locale-changed", update);
  return () => {
    toggle.removeEventListener("click", toggleDirectory);
    theme.removeEventListener("click", toggleTheme);
    directory.removeEventListener("keydown", dismiss);
    narrow.removeEventListener("change", resize);
    system.removeEventListener("change", update);
    window.removeEventListener("zicode:locale-changed", update);
    directory.hidden = originalHidden;
    root.style.colorScheme = originalScheme;
  };
}
