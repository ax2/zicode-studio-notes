import { useEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { findActiveOutlineId, type OutlineEntry } from "./notesLogic";

export function NotePreviewOutline({
  entries,
  collapsed,
  onToggle,
}: {
  entries: OutlineEntry[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const outlineListRef = useRef<HTMLOListElement | null>(null);
  const [activeOutlineId, setActiveOutlineId] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      const scrollHost = outlineListRef.current?.closest(".plugin-main-view");
      const viewportTop = scrollHost?.getBoundingClientRect().top ?? 0;
      const items = entries.flatMap(({ id }) => {
        const heading = document.getElementById(id);
        return heading ? [{ id, top: heading.getBoundingClientRect().top }] : [];
      });
      setActiveOutlineId(findActiveOutlineId(items, viewportTop));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateActive);
    };
    updateActive();
    // Scroll events do not bubble, but a capture-phase document listener
    // catches scrolls from any scrollable container (the app main view
    // scrolls internally, not the window).
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [entries]);

  useEffect(() => {
    if (collapsed || !activeOutlineId) return;
    const list = outlineListRef.current;
    if (!list) return;
    // Follow the active heading within the outline list without scrolling the article.
    const listStyle = getComputedStyle(list);
    const independentlyScrollable =
      list.scrollHeight > list.clientHeight + 1 &&
      (listStyle.overflowY === "auto" || listStyle.overflowY === "scroll");
    if (!independentlyScrollable) return;
    const item = Array.from(list.querySelectorAll<HTMLElement>("li[data-outline-id]")).find(
      (entry) => entry.getAttribute("data-outline-id") === activeOutlineId,
    );
    if (!item) return;
    const bounds = list.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [activeOutlineId, collapsed]);

  return (
    <nav className="notes-outline" aria-label={t("Outline")}>
      <div className="notes-outline-header">
        <h2>{t("Outline")}</h2>
        <button
          type="button"
          className="notes-outline-toggle"
          aria-expanded={!collapsed}
          aria-controls="notes-outline-list"
          title={collapsed ? t("Expand outline") : t("Collapse outline")}
          aria-label={
            collapsed
              ? `${t("Expand outline")} (${entries.length})`
              : `${t("Collapse outline")} (${entries.length})`
          }
          onClick={onToggle}
        >
          <span className="notes-outline-chevron" aria-hidden="true">
            <svg
              viewBox="0 0 12 12"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {collapsed ? <path d="M4 2l4 4-4 4" /> : <path d="M2 4l4 4 4-4" />}
            </svg>
          </span>
        </button>
      </div>
      <ol
        id="notes-outline-list"
        ref={outlineListRef}
        hidden={collapsed}
        onKeyDown={(event) => {
          const items = Array.from(
            outlineListRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
          );
          if (items.length === 0) return;
          if (event.key === "Home") {
            event.preventDefault();
            items[0]?.focus();
            return;
          }
          if (event.key === "End") {
            event.preventDefault();
            items[items.length - 1]?.focus();
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
            return;
          }
          event.preventDefault();
          const current = items.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === "ArrowDown"
              ? (current + 1) % items.length
              : (current - 1 + items.length) % items.length;
          items[next]?.focus();
        }}
      >
        {entries.map((entry) => (
          <li
            key={entry.id}
            data-outline-id={entry.id}
            className={`notes-outline-level-${entry.level}${
              entry.id === activeOutlineId ? " active" : ""
            }`}
          >
            <button
              type="button"
              title={entry.text}
              translate="no"
              aria-current={entry.id === activeOutlineId ? "location" : undefined}
              onClick={() =>
                document
                  .getElementById(entry.id)
                  ?.scrollIntoView?.({ behavior: "smooth", block: "start" })
              }
            >
              {entry.text}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
