import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { nativeBridge } from "./dev/bridge.mjs";

export default defineConfig(({ mode }) => ({
  plugins: mode === "native" ? [nativeBridge()] : [],
  // Keep the first cold page on one React instance, even without HMR.
  optimizeDeps: { include: ["react/jsx-dev-runtime"] },
  resolve: { alias: { "@zicode/studio-sdk": fileURLToPath(new URL("./sdk/dev.ts", import.meta.url)) } },
  server: { host: "127.0.0.1", port: mode === "native" ? 5183 : 5193, strictPort: true, cors: false, fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.cache/**", "**/*.sqlite3*"] } },
  build: { sourcemap: true },
  test: {
    environment: "jsdom",
    maxWorkers: 3,
    minWorkers: 1,
    poolOptions: { forks: { execArgv: Number(process.versions.node.split(".")[0]) >= 25 ? ["--no-experimental-webstorage"] : [] } },
  },
}));
