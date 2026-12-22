import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

export function nativeBridge() {
  let shutdown;
  return {
    name: "studio-notes-native",
    async closeBundle() { await shutdown?.(); },
    configureServer(server) {
      const exe = resolve(process.env.CARGO_TARGET_DIR || "native/target", "debug",
        process.platform === "win32" ? "studio-notes-dev.exe" : "studio-notes-dev");
      const host = spawn(exe, [], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
      const pending = [];
      let closed = false;
      function stop() {
        closed = true;
        for (const res of pending.splice(0)) res.writeHead(503).end();
      }
      host.on("error", stop).on("exit", stop);
      host.stdin.on("error", stop);
      const exited = new Promise(resolve => host.once("close", resolve));
      shutdown = async () => { host.stdin.end(); await exited; };
      createInterface({ input: host.stdout }).on("line", line => {
        pending.shift()?.writeHead(200, { "Content-Type": "application/json" }).end(line);
      });
      server.middlewares.use("/__studio/notes", async (req, res) => {
        if (closed) return res.writeHead(503).end();
        if (req.method !== "POST" || req.headers["content-type"] !== "application/json" ||
            !/^127\.0\.0\.1:\d+$/.test(req.headers.host) || req.headers.origin !== "http://" + req.headers.host)
          return res.writeHead(403).end();
        try {
          const parts = [];
          let length = 0;
          for await (const chunk of req) {
            if ((length += chunk.length) > 4 * 1024 * 1024) return res.writeHead(413).end();
            parts.push(chunk);
          }
          const request = JSON.parse(Buffer.concat(parts).toString());
          if (closed || pending.length >= 32) return res.writeHead(503).end();
          pending.push(res);
          host.stdin.write(JSON.stringify(request) + "\n");
        } catch { res.writeHead(400).end(); }
      });
    },
  };
}
