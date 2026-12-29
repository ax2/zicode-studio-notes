import { checkEngine } from "./visual-engine.mjs";
import { install } from "./studio-sdk.mjs";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const { version } = JSON.parse(read("package.json"));
const { contract: sdk } = install(process.cwd(), "verify");
if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== "v" + version)
  throw Error("Release tag and package version must match");
await checkEngine();
const paths = [
  ...readdirSync("src").filter(name => /\.tsx?$/.test(name)).map(name => "src/" + name),
  ...["models", "note_file", "validation", "move_history"].map(name => "native/src/" + name + ".rs"),
  "notes-app.css", "notes-list-layout.css", "zh-CN.js",
].sort();
const files = Object.fromEntries(paths.map(path => [path, read(path)]));
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const artifact = JSON.stringify({ format: 1, id: "com.zicode.notes", version, sdk, revision, files }) + "\n";
if (Buffer.byteLength(artifact) >= 8 * 1024 * 1024 || paths.length > 500)
  throw Error("Studio source release exceeds the host limits");
if (process.env.GITHUB_REF_TYPE === "tag") {
  if (revision !== process.env.GITHUB_SHA || !/^\d+\.\d+\.\d+$/.test(version))
    throw Error("Release must match a stable tagged commit");
  if (execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { encoding: "utf8" }).trim())
    throw Error("Source release requires a clean working tree");
}
mkdirSync("dist", { recursive: true });
writeFileSync("dist/studio-notes.json", artifact);
console.log(version, revision, paths.length, "files", createHash("sha256").update(artifact).digest("hex"));
