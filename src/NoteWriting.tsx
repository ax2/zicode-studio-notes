import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { t } from "@zicode/studio-sdk";
import { noteHtmlToMarkdown } from "./note-html-paste";
import type { VisualEditor } from "./visualTypes";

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
  const [source, replaceSource] = useState(() => ({ editor: props.editor, markdown: props.markdown }));
  const [writing, setWriting] = useState<typeof import("./WritingTools")>();
  const label = t("Visual editor");
  const { editor, locked, markdown } = props;

  useLayoutEffect(() => {
    latest.current = props;
    if (current.current !== markdown || source.editor !== editor) {
      // A restored draft or an attachment can replace the source externally.
      current.current = markdown;
      // A restore can return to the initial text after edits inside the engine.
      replaceSource({ editor, markdown });
    }
    editor.current?.update(locked, label, t("Untitled task"));
  });

  useLayoutEffect(() => {
    const host = document.createElement("div");
    if (!root.current) return;
    root.current.append(host);
    let live = true;
    const { editor, markdown: initial } = source;
    setWriting(undefined);
    const failed = () => { if (live) latest.current.failed(); };
    void import("./WritingTools").then(async engine => {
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
      setWriting(engine);
    }).catch(failed);
    return () => {
      live = false;
      host.remove();
      const instance = editor.current;
      editor.current = null;
      void instance?.destroy();
    };
  }, [source]);

  return <div className="notes-writing">
    {writing ? <writing.WritingToolbar editor={editor} locked={locked} /> : <p role="status">{t("Loading editor…")}</p>}
    <div ref={root} className="notes-writing-body" translate="no" onCompositionStart={props.startComposition}
      onCompositionEnd={props.endComposition} />
  </div>;
}
