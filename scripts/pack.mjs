import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const { version } = JSON.parse(read("package.json"));
const sdk = JSON.parse(read("sdk/package.json")).version;
if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== "v" + version)
  throw Error("Release tag and package version must match");
const paths = [
  ...readdirSync("src").filter(name => /\.tsx?$/.test(name)).map(name => "src/" + name),
  ...["models", "note_file", "validation", "move_history"].map(name => "native/src/" + name + ".rs"),
  "notes-app.css", "notes-list-layout.css", "zh-CN.js",
].sort();
const files = Object.fromEntries(paths.map(path => [path, read(path)]));
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const artifact = JSON.stringify({ format: 1, id: "com.zicode.notes", version, sdk, revision, files }) + "\n";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/studio-notes.json", artifact);
console.log(version, revision, paths.length, "files", createHash("sha256").update(artifact).digest("hex"));
