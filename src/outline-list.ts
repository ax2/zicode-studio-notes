import type { KeyboardEvent } from "react";

// The shell, sidebar and editor headers share the window with the article.
// Size the list to its actual scroll host, including in compact layouts.
export function fitOutlineList(list: HTMLOListElement, host: Element | null) {
  if (list.hidden || !host) return;
  const space = host.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
  list.style.setProperty("--notes-outline-space", Math.floor(space) + "px");
}

export function revealOutlineItem(list: HTMLOListElement, item: Element | null) {
  if (!item || list.scrollHeight <= list.clientHeight + 1) return;
  const bounds = list.getBoundingClientRect();
  const row = item.getBoundingClientRect();
  if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
  else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
}

export function moveOutlineFocus(event: KeyboardEvent<HTMLOListElement>) {
  if (!["Home", "End", "ArrowDown", "ArrowUp"].includes(event.key)) return;
  const list = event.currentTarget;
  const items = Array.from(list.querySelectorAll("button"));
  const count = items.length;
  if (!count) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = event.key === "ArrowDown" ? 1 : -1;
  const index = event.key === "Home" ? 0 : event.key === "End" ? count - 1 : (current + step + count) % count;
  const next = items[index];
  next.focus({ preventScroll: true });
  revealOutlineItem(list, next);
}
