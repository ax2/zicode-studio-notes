import { t } from "@zicode/studio-sdk";

export { downloadFile as defaultDownloadFile } from "@zicode/studio-sdk";

export async function defaultChooseFile(accept: string): Promise<File | null> {
  return (await openNotesPicker(accept, false))[0] ?? null;
}

export function defaultChooseFolder(): Promise<File[]> {
  return openNotesPicker("", true);
}

function openNotesPicker(accept: string, directory: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    if (directory) input.setAttribute("webkitdirectory", "");
    input.hidden = true;
    const editor = document.activeElement;
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
      // WebView2 can leave keyboard focus on the native frame even though the
      // editor is still the active DOM element. Never redirect a new selection.
      if (editor instanceof HTMLTextAreaElement && document.activeElement === editor && !document.hasFocus()) {
        const { __TAURI__ } = globalThis as {
          __TAURI__?: { core?: { invoke?: (command: string, args: { action: string }) => Promise<unknown> } };
        };
        void __TAURI__?.core?.invoke?.("desktop_window_control", { action: "resumeAfterPicker" }).catch(() => {});
      }
    };
    // WebView2 can restore window focus before delivering the file selection.
    input.addEventListener("cancel", () => finish([]), { once: true });
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])), { once: true });
    document.body.append(input);
    input.click();
  });
}

export function defaultFileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const failed = () =>
      reject(new Error(t("Could not read the attachment file. Choose it again and retry.")));
    reader.onerror = failed;
    reader.onabort = failed;
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        failed();
        return;
      }
      const separator = reader.result.indexOf(",");
      if (separator < 0 || !reader.result.slice(separator + 1)) {
        failed();
        return;
      }
      resolve(reader.result.slice(separator + 1));
    };
    reader.readAsDataURL(file);
  });
}
