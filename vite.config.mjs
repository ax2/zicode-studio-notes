import { fileURLToPath } from "node:url";
import { studioSettingsPlugin } from "./sdk/standalone-settings-server.js";
import { defineConfig } from "vitest/config";
import { nativeBridge } from "./dev/bridge.mjs";

// Keep this check on the standalone entry. The optional Milkdown engine has its own chunk.
const checkStandaloneEntry = {
  name: "notes-standalone-entry",
  apply: "build",
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === "chunk" && file.moduleIds.some(id => /\.(test|fixture)\.tsx?$/.test(id)))
        this.error("Test code must not ship in a Notes runtime chunk: " + file.fileName);
    }
    const entries = Object.values(bundle).filter(file => file.type === "chunk" && file.isEntry);
    if (entries.length !== 1 || entries[0].imports.length) this.error("Expected a single Notes startup script");
    const entry = entries[0];
    if (Buffer.byteLength(entry.code) >= 500_000) this.error("Notes startup script must stay below 500 kB");
    // Recovery can still append a saved link without shipping the desktop uploader.
    if (Object.entries(entry.modules).some(([id, mod]) =>
      id.endsWith("/attachment-uploads.ts") && mod.renderedExports.includes("createAttachmentUpload")))
      this.error("Unexpected desktop attachment upload in Notes startup script");
    const unexpected = entry.moduleIds.filter(id =>
      /\/(CaptureForm|ModelToolPicker|web-capture|chat-note-capture|desktop-draft-repository|desktop-shortcut-repository|tray-pinned-notes|notes-sync-refresh|NotesSyncTab|NotesImportPreview|TrashView|import-tools|visualEngine)\.tsx?$/.test(id));
    if (unexpected.length) this.error("Unexpected Notes startup modules: " + unexpected.join(", "));
  },
};

export default defineConfig(({ command, mode }) => ({
  define: command === "build" ? { __STUDIO_NOTES_STANDALONE__: true } : {},
  plugins: [checkStandaloneEntry, studioSettingsPlugin("notes"), ...(mode === "native" ? [nativeBridge()] : [])],
  // Keep the first cold page on one React instance, even without HMR.
  optimizeDeps: { include: ["react/jsx-dev-runtime", "react/jsx-runtime", "mdast-util-from-markdown"] },
  resolve: { alias: { "@zicode/studio-sdk": fileURLToPath(new URL("./sdk/dev.ts", import.meta.url)) } },
  server: { host: "127.0.0.1", port: mode === "native" ? 5183 : 5193, strictPort: true, cors: false, fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.cache/**", "**/*.sqlite3*"] } },
  build: { target: "es2022", sourcemap: true },
  test: {
    environment: "jsdom",
    maxWorkers: 3,
    minWorkers: 1,
    poolOptions: { forks: { execArgv: Number(process.versions.node.split(".")[0]) >= 25 ? ["--no-experimental-webstorage"] : [] } },
  },
}));
