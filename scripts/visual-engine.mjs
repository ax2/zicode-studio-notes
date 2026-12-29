// Adapted from ax2/zicode-studio-blog scripts/visual-engine.mjs (MIT, see LICENSE).
import { build } from "vite";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const target = "src/visualEngine.ts";

// Studio consumes a source archive, without this repository's node_modules.
// Keep the dynamic import boundary and bundle only the editor's browser engine.
async function visualEngine() {
  const result = await build({
    configFile: false, publicDir: false, logLevel: "error",
    build: { write: false, target: "es2022", modulePreload: false,
      rollupOptions: { input: "editor/engine.ts", preserveEntrySignatures: "strict",
        output: { format: "es", inlineDynamicImports: true } } },
  });
  const [chunk, ...other] = result.output;
  if (other.length || chunk.type !== "chunk" || chunk.imports.length || !chunk.exports.includes("mount"))
    throw Error("Expected a self-contained Milkdown module");

  // Retain the notices of the packages actually included by Rollup.
  const names = new Map();
  for (const id of chunk.moduleIds) {
    const name = id.split("/node_modules/").pop()?.match(/^(@[^/]+\/[^/]+|[^/]+)\//)?.[1];
    if (!name || !id.includes("/node_modules/") || names.has(name)) continue;
    const dir = id.slice(0, id.lastIndexOf("/node_modules/") + "/node_modules/".length) + name;
    const license = readdirSync(dir).find(file => /^licen[sc]e(\.\w+)?$/i.test(file));
    if (license) names.set(name, read(dir + "/" + license).trim());
  }
  const notices = [...names.keys()].sort().map(name => name + "\n" + names.get(name)).join("\n\n");
  return "// @ts-nocheck\n// Generated from editor/engine.ts by bun run editor:build. Do not edit.\n/*!\n" + notices.replace(/[ \t]+$/gm, "").replaceAll("*/", "* /") + "\n*/\n" + chunk.code.replace(/[ \t]+$/gm, "");
}

export async function checkEngine() {
  if (await visualEngine() !== read(target)) throw Error("Milkdown bundle is stale. Run bun run editor:build.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  writeFileSync(target, await visualEngine());
