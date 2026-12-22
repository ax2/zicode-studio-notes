import { execFileSync } from "node:child_process";
import { createServer } from "vite";
execFileSync("cargo", ["build", "--locked", "--manifest-path", "native/Cargo.toml"], { stdio: "inherit" });
const server = await createServer({ mode: "native" });
await server.listen();
server.printUrls();
