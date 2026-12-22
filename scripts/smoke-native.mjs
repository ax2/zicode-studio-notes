import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const directory = mkdtempSync(join(tmpdir(), "studio-notes-"));
process.env.STUDIO_NOTES_DEV_DIR = directory;
async function session(check) {
  const server = await createServer({ mode: "native", optimizeDeps: { noDiscovery: true, include: [] }, server: { port: 0 } });
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
    await check(async (request, from = origin) => {
      const response = await fetch(origin + "/__studio/notes", {
        method: "POST", headers: { origin: from, "content-type": "application/json" },
        body: JSON.stringify(request), signal: AbortSignal.timeout(8000),
      });
      if (from !== origin) return response.status;
      assert.equal(response.status, 200);
      return response.json();
    });
  } finally { await server.close(); }
}
const book = "5ec5ac76-5f30-4fb6-9e4d-2ef62ec1af20";
const note = { id: "7cc23ef9-517d-42de-874d-73641e3f2438", notebookId: book, version: "1",
  title: "调试", tags: ["demo"], createdAt: "2026-01-01", updatedAt: "2026-01-01", content: "# 独立笔记\n\n" };
const state = { books: [{ id: book, title: "示例" }], notes: [note], trash: [], order: null };
try {
  await session(async call => {
    assert.equal(await call({kind:"read"}, "https://example.invalid"), 403);
    assert.equal((await call({kind:"read", path:"other"})).error, "invalid_parameters");
    assert.equal((await call({kind:"sync"})).error, "invalid_parameters");
    assert.deepEqual((await call({kind:"read"})).data, {revision:0, state:null});
    assert.equal((await call({kind:"commit", revision:0, state})).data.revision, 1);
  });
  await session(async call => {
    assert.deepEqual((await call({kind:"read"})).data, {revision:1, state});
    assert.equal((await call({kind:"commit", revision:0, state})).error, "version_conflict");
    const invalid = { ...state, notes: [{...note, title:" "}] };
    assert.equal((await call({kind:"commit", revision:1, state:invalid})).error, "invalid_parameters");
    assert.deepEqual((await call({kind:"read"})).data, {revision:1, state});
  });
  console.log("Verified persistence across restart, validation, conflict and origin isolation");
} finally {
  rmSync(directory, {recursive:true, force:true, maxRetries:5});
}
