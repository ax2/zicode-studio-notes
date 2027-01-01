// Exercise the published files with the locked SDK and test runner provided by this checkout.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const { files } = JSON.parse(readFileSync("dist/studio-notes.json", "utf8"));
const suites = ["Tab", "History", "RunControl", "ConflictsReview", "Leave"].map(name => "src/NotesSync" + name + ".test.tsx");
for (const file of [...suites, "notes-app.css", "zh-CN.js"]) {
  if (!files[file]) throw Error("Missing sync source package file: " + file);
}
const root = mkdtempSync(resolve("dist/sync-test-"));
try {
  mkdirSync(join(root, "src"));
  for (const [file, source] of Object.entries(files)) {
    if (/^src\/[\w.-]+\.tsx?$/.test(file) || file === "zh-CN.js" || file === "notes-app.css")
      writeFileSync(join(root, file), source);
  }
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx" } }));
  execFileSync(process.execPath, [
    resolve("node_modules/vitest/vitest.mjs"), "run", "--config", resolve("vite.config.mjs"), "src/NotesSync",
  ], { cwd: root, stdio: "inherit" });
} finally {
  rmSync(root, { recursive: true, force: true });
}
