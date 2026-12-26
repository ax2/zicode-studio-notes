import { setLocale } from "@zicode/studio-sdk";
import { setupNotesApp } from "../src";
import { defaultChooseFile, defaultChooseFolder } from "../src/transfer-files";
import { createGateway } from "./gateway";

const native = import.meta.env.MODE === "native";
const zh = new URLSearchParams(location.search).get("lang") !== "en";
setLocale(zh ? "zh-CN" : "en");
document.documentElement.lang = zh ? "zh-CN" : "en";
document.body.dataset.activePlugin = "com.zicode.notes";
const link = document.querySelector<HTMLAnchorElement>("#language")!;
link.href = zh ? "?lang=en" : "?lang=zh-CN";
link.textContent = zh ? "English" : "简体中文";
document.querySelector("#mode")!.textContent = native ? "Rust · SQLite" : zh ? "内存模式 · 刷新重置" : "Memory · Resets on reload";
const status = document.createElement("output");
status.setAttribute("role", "status");
document.querySelector("#shell")!.appendChild(status);
let timer = 0;
function clearNotice() {
  // A previous success must not stay visible beside a new import error.
  window.clearTimeout(timer);
  status.textContent = "";
}
const app = setupNotesApp({
  gateway: createGateway(native),
  isolated: true,
  chooseFile(accept) {
    clearNotice();
    return defaultChooseFile(accept);
  },
  chooseFolder() {
    clearNotice();
    return defaultChooseFolder();
  },
  getTarget: () => ({ sceneId: "programming", workspaceId: native ? "dev-native" : "dev-memory" }),
  notify(message) {
    status.textContent = message;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { status.textContent = ""; }, 4000);
  },
  confirmDelete: message => window.confirm(message),
  confirmRestore: message => window.confirm(message),
})!;
app.renderNavigation(document.querySelector("#directory")!);
app.renderContent(document.querySelector("#app")!);
import.meta.hot?.dispose(() => app.destroy());
