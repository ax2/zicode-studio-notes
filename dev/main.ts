import { setupNotesApp } from "../src/notes-view";
import { createGateway } from "./gateway";
import { setupShellLanguage } from "./shell-language";
import { setupShellLayout } from "./shell-layout";

// A top-level await causes Rollup to preload shared code as extra entry scripts.
let disposed = false;
let unmount: (() => void) | undefined;
export function dispose() {
  disposed = true;
  unmount?.();
  unmount = undefined;
}
import.meta.hot?.dispose(dispose);

export const ready = import("../sdk/standalone-settings").then(async ({ loadStudioSettings, addStudioSettingsButton, standaloneModels }) => {
  const studio = await loadStudioSettings();
  if (disposed) return;
  if (studio.theme) {
    document.documentElement.dataset.theme = studio.theme;
    document.documentElement.style.colorScheme = ["night", "midnight", "dawn"].includes(studio.theme) ? "dark" : "light";
  }
  const native = import.meta.env.MODE === "native";
  const stopLanguage = setupShellLanguage(native, studio.locale);
  const stopLayout = setupShellLayout();
  const previousPlugin = document.body.dataset.activePlugin;
  document.body.dataset.activePlugin = "com.zicode.notes";
  const status = document.createElement("output");
  status.setAttribute("role", "status");
  const shell = document.querySelector("#shell")!;
  shell.appendChild(status);
  let timer = 0;
  function clearNotice() {
    // A previous success must not stay visible beside a new import error.
    window.clearTimeout(timer);
    status.textContent = "";
  }
  const { view: app } = setupNotesApp({
    clearNotice,
    gateway: createGateway(native),
    models: standaloneModels(),
    isolated: true,
    getTarget: () => ({ sceneId: "programming", workspaceId: native ? "dev-native" : "dev-memory" }),
    notify(message) {
      status.textContent = message;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { status.textContent = ""; }, 4000);
    },
    confirmDelete: message => window.confirm(message),
    confirmRestore: message => window.confirm(message),
  });
  app.renderNavigation(document.querySelector("#directory")!);
  app.renderContent(document.querySelector("#app")!);
  // The SDK reads the document language when creating its button. Remount
  // only that control, without reloading shared settings or the editor.
  let removeSettings = addStudioSettingsButton(shell);
  function refreshSettingsButton() {
    removeSettings();
    removeSettings = addStudioSettingsButton(shell);
  }
  window.addEventListener("zicode:locale-changed", refreshSettingsButton);
  unmount = () => {
    window.removeEventListener("zicode:locale-changed", refreshSettingsButton);
    removeSettings();
    stopLayout();
    stopLanguage();
    if (previousPlugin === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = previousPlugin;
    clearNotice();
    status.remove();
    app.destroy();
  };
});
