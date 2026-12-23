// Generated from ax2/zicode-studio-sdk/scripts/studio-sdk.mjs, protocol 1.
// Keep the installer on reviewed branches. An upgrade is data only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export const stable = s => typeof s === "string" && /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(s);
export const limit = 4 * 1024 * 1024;
const id = "@zicode/studio-sdk";
const script = fileURLToPath(import.meta.url);
const sourcePath = /^(?:core\/(?:index\.ts|package\.json)|shared\/(?:frontend\/src|public)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.d)?\.(?:[jt]sx?))$/;
const targetPath = /^(?:sdk|packages\/studio-sdk|frontend\/src|public)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.d)?\.(?:[jt]sx?|json)$/;

export function validatePin(pin) {
  assert(pin?.format === 1 && pin.id === id && pin.contract === "1.0.0" && stable(pin.version) &&
    pin.version.startsWith("1.") && /^[0-9a-f]{40}$/.test(pin.revision) && /^[0-9a-f]{64}$/.test(pin.sha256) &&
    Object.keys(pin).length === 6, "Invalid or incompatible Studio SDK lock");
  return pin;
}

export function decode(pin, bytes) {
  validatePin(pin);
  assert(bytes.length > 0 && bytes.length < limit && hash(bytes) === pin.sha256, "Studio SDK digest mismatch");
  const { format, id, version, contract, revision, files } = JSON.parse(bytes);
  assert.deepEqual({ format, id, version, contract, revision, sha256: pin.sha256 }, pin, "SDK release identity mismatch");
  const keys = Object.keys(files);
  assert(keys.length <= 500 && keys.includes("core/index.ts") && keys.includes("core/package.json") &&
    new Set(keys.map(k => k.toLowerCase())).size === keys.length, "Incomplete or duplicate SDK sources");
  assert.deepEqual(keys, [...keys].sort(), "Noncanonical SDK order");
  for (const k of keys) {
    assert(sourcePath.test(k) && typeof files[k] === "string" && !/[\r\0]/.test(files[k]), "Invalid SDK source " + k);
  }
  const pkg = JSON.parse(files["core/package.json"]);
  assert(pkg.name === id && pkg.version === version && pkg.studioContract === contract, "Invalid SDK package");
  assert(JSON.stringify({ format, id, version, contract, revision, files }) + "\n" === bytes.toString(), "Noncanonical SDK archive");
  return files;
}

export function download(pin) {
  validatePin(pin);
  return execFileSync(process.platform === "win32" ? "curl.exe" : "curl", [
    "-q", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
    "--retry", "2", "--max-time", "90", "--max-filesize", String(limit),
    "https://github.com/ax2/zicode-studio-sdk/releases/download/v" + pin.version + "/studio-sdk.json",
  ], { maxBuffer: limit, windowsHide: true });
}

// Every destination is selected by the consumer. Releases cannot add write paths.
function inspect(root, key) {
  const file = resolve(root, key);
  for (let dir = dirname(file); dir !== root; dir = dirname(dir)) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    assert(dir !== dirname(dir) && (!stat || stat.isDirectory()), "Unexpected SDK directory " + key);
  }
  const stat = lstatSync(file, { throwIfNoEntry: false });
  assert(!stat || (stat.isFile() && stat.nlink === 1), "Unexpected SDK file " + key);
  return stat ? readFileSync(file) : undefined;
}

function replace(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const pending = path + "." + randomUUID() + ".tmp";
  writeFileSync(pending, content, { flag: "wx" });
  renameSync(pending, path);
}

export function install(root, command, obtain = download) {
  assert(["restore", "verify"].includes(command), "Expected restore or verify");
  const restore = command === "restore";
  const pin = validatePin(JSON.parse(inspect(root, "studio-sdk.lock.json")));
  const mapping = JSON.parse(inspect(root, "studio-sdk.files.json"));
  const keys = Object.keys(mapping);
  assert(keys.length > 0 && keys.length <= 500 && new Set(keys.map(k => k.toLowerCase())).size === keys.length, "Bad SDK layout");
  for (const key of keys) {
    assert(targetPath.test(key) && !/(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/)/i.test(key) &&
      typeof mapping[key] === "string" && sourcePath.test(mapping[key]), "Invalid SDK layout " + key);
  }
  if (lstatSync(resolve(root, ".git"), { throwIfNoEntry: false })) {
    const git = (args, input) => execFileSync("git", args, { cwd: root, input, encoding: "utf8", windowsHide: true });
    assert.equal(git(["ls-files", "-z", "--", ...keys]), "", "SDK sources must not be tracked by the consumer");
    const ignored = new Set(git(["check-ignore", "-z", "--no-index", "--stdin"], keys.join("\0") + "\0").split("\0"));
    for (const key of keys) assert(ignored.has(key), "SDK file must be ignored: " + key);
  }

  const cache = ".cache/studio-sdk/";
  const blob = cache + pin.sha256 + ".json";
  const receipt = cache + "installed.json";
  const saved = inspect(root, blob);
  assert(restore || saved, "Run sdk:restore before verification");
  const bytes = saved ?? obtain(pin);
  const files = decode(pin, bytes);
  const last = JSON.parse(inspect(root, receipt) ?? "{}");
  const changes = [], next = {};
  for (const key of keys) {
    const data = files[mapping[key]];
    assert.equal(typeof data, "string", "Missing SDK source " + mapping[key]);
    const local = inspect(root, key)?.toString("utf8").replaceAll("\r\n", "\n");
    next[key] = hash(data);
    if (local === data) continue;
    assert(restore && (local === undefined || (Object.hasOwn(last, key) && hash(local) === last[key])),
      "Missing or modified SDK file " + key + ". Save changes in the SDK repository first.");
    changes.push([resolve(root, key), data]);
  }
  // Preflight every path before writing anything. Never delete files outside this map.
  if (restore) {
    if (!saved) replace(resolve(root, blob), bytes);
    for (const [path, value] of changes) replace(path, value);
    if (JSON.stringify(last) !== JSON.stringify(next)) replace(resolve(root, receipt), JSON.stringify(next) + "\n");
  }
  return { version: pin.version, contract: pin.contract, files: keys.length, changed: changes.length };
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  const root = dirname(dirname(script));
  const input = process.env.STUDIO_SDK_ARCHIVE;
  const result = install(root, process.argv[2], input ? () => readFileSync(input) : download);
  console.log("Studio SDK", result.version, "contract", result.contract, result.files, "files,", result.changed, "changed");
}
