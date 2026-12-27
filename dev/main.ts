import { createNotesStore } from "../src/notesStore";
import { createNotesView } from "../src/notes-view";
import { createGateway } from "./gateway";
import { setupShellLanguage } from "./shell-language";

const native = import.meta.env.MODE === "native";
const stopLanguage = setupShellLanguage(native);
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
const store = createNotesStore({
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
const app = createNotesView(store, clearNotice);
app.renderNavigation(document.querySelector("#directory")!);
app.renderContent(document.querySelector("#app")!);
import.meta.hot?.dispose(() => {
  stopLanguage();
  clearNotice();
  status.remove();
  app.destroy();
});
