import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { t } from "@zicode/studio-sdk";
import { noteHtmlToMarkdown } from "./note-html-paste";
import type { Action, VisualEditor } from "./visualTypes";

const tools = [
  ["heading", "H2", "Heading"], ["bold", "B", "Bold (Ctrl+B)"], ["italic", "I", "Italic (Ctrl+I)"],
  ["list", "•", "Bullet list"], ["code", "</>", "Code block"], ["table", "▦", "Insert table"],
] as const;

interface Props {
  editor: RefObject<VisualEditor | null>;
  markdown: string;
  locked: boolean;
  change(value: string): void;
  failed(): void;
  simplified(): void;
  startComposition(): void;
  endComposition(): void;
}

export function NoteWriting(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const current = useRef(props.markdown);
  const [generation, reload] = useState(0);
  const [ready, setReady] = useState(false);
  const [link, setLink] = useState(false);
  const label = t("Visual editor");
  const { editor, locked, markdown } = props;

  useLayoutEffect(() => {
    latest.current = props;
    if (current.current !== markdown) {
      // A restored draft or an attachment can replace the source externally.
      current.current = markdown;
      reload(n => n + 1);
    }
    editor.current?.update(locked, label, t("Untitled task"));
  });

  useLayoutEffect(() => {
    const host = document.createElement("div");
    root.current!.append(host);
    let live = true;
    const initial = current.current;
    setReady(false);
    setLink(false);
    const failed = () => { if (live) latest.current.failed(); };
    void import("./visualEngine").then(async engine => {
      if (!live) return;
      const instance = await engine.mount(host, initial, {
        label: t("Visual editor"), unavailable: t("Image unavailable"),
        paste(html: string) {
          const result = noteHtmlToMarkdown(html);
          if (live && result.simplified) latest.current.simplified();
          return result.markdown;
        },
        changed(value: string) {
          if (!live || latest.current.locked || !editor.current) return;
          current.current = value;
          latest.current.change(value);
        },
        failed,
      }) as VisualEditor;
      if (!live) return instance.destroy();
      editor.current = instance;
      instance.update(latest.current.locked, t("Visual editor"), t("Untitled task"));
      setReady(true);
    }).catch(failed);
    return () => {
      live = false;
      host.remove();
      const instance = editor.current;
      editor.current = null;
      void instance?.destroy();
    };
  }, [editor, generation]);

  const format = (action: Action) => editor.current?.format(action);
  return <div className="notes-writing">
    <div className="notes-format-bar" role="toolbar" aria-label={t("Markdown formatting")}>
      {tools.map(([action, glyph, name]) => <button type="button" key={action} className="notes-format-btn"
        aria-label={t(name)} title={t(name)} disabled={!ready || locked}
        onMouseDown={event => event.preventDefault()} onClick={() => format(action)}>{glyph}</button>)}
      <button className="notes-format-btn" type="button" disabled={!ready || locked}
        aria-expanded={link} onClick={() => setLink(!link)}>{t("Link")}</button>
    </div>
    {link && <form onSubmit={event => {
      event.preventDefault();
      const url = String(new FormData(event.currentTarget).get("url")).trim();
      if (!/^(https?:\/\/|mailto:|zicode-note:\/\/)[^\s]+$/i.test(url)) return;
      const view = editor.current;
      view?.format("link", url, view.selected());
      setLink(false);
    }}>
      <input className="ui-input" name="url" required type="url" aria-label={t("Link")} placeholder="https://"
        pattern="(https?://|mailto:|zicode-note://).+" />
      <button className="ui-button" type="submit">{t("Insert link")}</button>
      <button className="ui-button" type="button" onClick={() => setLink(false)}>{t("Cancel")}</button>
    </form>}
    {!ready && <p role="status">{t("Loading editor…")}</p>}
    <div ref={root} className="notes-writing-body" translate="no" onCompositionStart={props.startComposition}
      onCompositionEnd={props.endComposition} />
  </div>;
}
