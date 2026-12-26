// The action lives in a wrapping header portal, separate from the editor and its menu.
export function positionNoteMenu(anchor: HTMLElement, menu: HTMLElement) {
  const place = () => {
    const rect = anchor.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = rect.top;
    const flipped = menu.scrollHeight > below && above > below;
    const inset = flipped ? window.innerHeight - rect.top : rect.bottom;
    menu.toggleAttribute("data-above", flipped);
    menu.style.setProperty("--notes-menu-edge", `${inset}px`);
    menu.style.setProperty("--notes-menu-right", `${window.innerWidth - rect.right}px`);
  };
  place();
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
  observer?.observe(anchor);
  observer?.observe(menu);
  // A second header row changes the toolbar position without changing the button size.
  const header = anchor.closest("#page-header-actions")?.parentElement ?? anchor.closest(".notes-editor-toolbar");
  if (header) observer?.observe(header);
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  };
}
