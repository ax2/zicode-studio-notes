import type { ReactNode, Ref } from "react";
import { t } from "@zicode/studio-sdk";
import type { NotesStore } from "./notesStore";

export function NavSection({
  titleKey,
  store,
  defaultExpanded = false,
  rememberAs,
  children,
  actions,
  titleRef,
}: {
  titleKey: "Notebooks" | "Quick access" | "Tags" | "Data management";
  store: NotesStore;
  defaultExpanded?: boolean;
  rememberAs?: string;
  children: ReactNode;
  actions?: ReactNode;
  titleRef?: Ref<HTMLElement>;
}) {
  const preferenceKey = store(state => rememberAs ? "zicode-notes-nav:" + state.shortcutsScope + ":" + rememberAs : undefined);
  const key = preferenceKey ?? titleKey;
  const sessionPreference = store(state => state.expandedNavSections.get(key));
  let expanded = sessionPreference ?? defaultExpanded;
  if (preferenceKey && sessionPreference === undefined) {
    try { expanded = localStorage.getItem(preferenceKey) === "open"; }
    catch { /* Sidebar navigation still works without local preferences. */ }
  }
  const toggle = store((state) => state.toggleNavSection);
  const disclosure = (
    <details className="notes-nav-section" open={expanded}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: section toggle pattern preserved from the vanilla nav */}
      <summary
        ref={titleRef}
        className="notes-nav-section-title"
        onClick={(event) => {
          event.preventDefault();
          toggle(key, expanded);
          if (preferenceKey) {
            try { localStorage.setItem(preferenceKey, expanded ? "closed" : "open"); }
            catch { /* Keep the current setting in this session. */ }
          }
        }}
      >
        {t(titleKey)}
      </summary>
      <div className="notes-nav-section-body">{children}</div>
    </details>
  );
  return actions ? <div className="notes-nav-section-with-actions">
    {disclosure}
    <div className="notes-nav-section-actions">{actions}</div>
  </div> : disclosure;
}
