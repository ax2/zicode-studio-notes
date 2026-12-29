import { loadStudioSettings, addStudioSettingsButton } from "../sdk/standalone-settings";
import { setupNotesApp } from "../src/notes-view";
import { createGateway } from "./gateway";
import { setupShellLanguage } from "./shell-language";
import { setupShellLayout } from "./shell-layout";

const studio = await loadStudioSettings();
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
document.querySelector("#shell")!.appendChild(status);
let timer = 0;
function clearNotice() {
  // A previous success must not stay visible beside a new import error.
  window.clearTimeout(timer);
  status.textContent = "";
}
const { view: app } = setupNotesApp({
  clearNotice,
  gateway: createGateway(native),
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
export function dispose() {
  stopLayout();
  stopLanguage();
  if (previousPlugin === undefined) delete document.body.dataset.activePlugin;
  else document.body.dataset.activePlugin = previousPlugin;
  clearNotice();
  status.remove();
  app.destroy();
}
import.meta.hot?.dispose(dispose);

const removeSettings = addStudioSettingsButton(document.querySelector("#shell")!);
import.meta.hot?.dispose(removeSettings);
