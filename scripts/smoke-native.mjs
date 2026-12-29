import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createServer } from "vite";

const tempRoot = resolve(tmpdir());
const directory = mkdtempSync(join(tempRoot, "studio-notes-"));
async function session(name, check) {
  // Vite starts a new native host when we create the server. Each process
  // inherits only its own database location, including when both are live.
  process.env.STUDIO_NOTES_DEV_DIR = join(directory, name);
  const server = await createServer({ mode: "native", optimizeDeps: { noDiscovery: true, include: [] }, server: { hmr: false, watch: null } });
  try {
    // Reserve a loopback socket without competing with interactive dev sessions.
    const listening = once(server.httpServer, "listening");
    server.httpServer.listen(0, "127.0.0.1");
    await listening;
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    const send = (path, init, from = origin) => {
      assert.equal(path, "/__studio/notes");
      return fetch(origin + path, {
        ...init, headers: { ...init.headers, origin: from }, signal: AbortSignal.timeout(8000),
      });
    };
    const call = async (request, from = origin) => {
      const response = await send("/__studio/notes", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
      }, from);
      if (from !== origin) return response.status;
      assert.equal(response.status, 200);
      return response.json();
    };
    const { createGateway } = await server.ssrLoadModule("/dev/gateway.ts");
    return await check({ origin, call, api: createGateway(true, send), peer: createGateway(true, send), server });
  } finally { await server.close(); }
}

const book = "5ec5ac76-5f30-4fb6-9e4d-2ef62ec1af20";
const note = { id: "7cc23ef9-517d-42de-874d-73641e3f2438", notebookId: book, version: "1",
  title: "调试", tags: ["demo"], createdAt: "2026-01-01", updatedAt: "2026-01-01", content: "# 独立笔记\n\n" };
const state = { books: [{ id: book, title: "示例" }], notes: [note], trash: [], order: null };
const scope = ["programming", "dev-native"];
const read = {kind:"read"};
const initial = {kind:"commit", revision:0, state};
const other = {...note, content:"第二份资料，不随原笔记更改"};
try {
  await session("note-limit", async ({call, api, server}) => {
    // Compare the browser's estimate with the actual Rust writer, bypassing the
    // gateway guard for the second commit. Neither off-by-one direction is OK.
    const {noteBodyCapacity} = await server.ssrLoadModule("/dev/note-file-size.ts");
    const time = "2026-01-01T12:00:00.000Z";
    const candidate = {
      ...note, title: '周末 "冬季"', icon: "🌻", tags: ["旅行", "a\\b"], updatedAt: time,
      previousNotebookIds: ["debfb5a2-bf1e-4859-bb87-1b9b9fb8026f"],
      source: {
        url:"https://example.invalid/notes", capturedAt:time, contentHash:"synthetic",
        documentRevision:"test", author:"示例", publishedAt:time, siteName:"合成资料", image:"cover",
      },
    };
    const room = noteBodyCapacity(candidate);
    const content = "春".repeat(Math.floor((room - 1) / 3)) + "a".repeat((room - 1) % 3) + "\n";
    const exact = {...candidate, content};
    const command = (revision, entry) => ({kind:"commit", revision, state:{...state, notes:[entry]}});
    assert.equal((await call(command(0, exact))).data?.revision, 1);
    const saved = (await api.save(...scope, exact)).note;
    const oversized = {...saved, content: content + "x"};
    assert.equal((await call(command(2, oversized))).error, "payload_too_large");
    await assert.rejects(api.save(...scope, oversized), {code:"payload_too_large"});
    const after = (await call(read)).data;
    assert.equal(after.revision, 2);
    assert.deepEqual(after.state.notes, [saved]);
    // Escaping expands newlines in the transport. Each note fits on disk,
    // but writing the entire development snapshot must fail atomically.
    const lines = "\n".repeat(850_000);
    await api.create(...scope, book, {title:"one", content:lines});
    await assert.rejects(api.create(...scope, book, {title:"two", content:lines}),
      {code:"payload_too_large", message:/4 MiB/});
    const unchanged = (await call(read)).data;
    assert.equal(unchanged.revision, 3);
    assert.deepEqual(unchanged.state.notes.map(entry => entry.title), ["one", exact.title]);
  });
  const branch = await session("bootstrap", async ({api, peer, call}) => {
    const results = await Promise.all([api.list(...scope, {}), peer.list(...scope, {})]);
    assert.deepEqual(results[0], results[1]);
    const {revision, state} = (await call(read)).data;
    assert.equal(revision, 1);
    assert.equal(state.books.length, 1);
    assert.equal(state.notes.length, 1);
    assert.equal(results[0].snapshot.notebooks[0].id, state.books[0].id);
    assert.equal(results[0].snapshot.notes[0].id, state.notes[0].id);
    assert.equal(results[0].snapshot.notes[0].version, state.notes[0].version);
    const {notebook: parent} = await api.createNotebook(...scope, {title:"临时项目", icon:"📁"});
    const {notebook: child} = await api.createNotebook(...scope, {title:"冬季", icon:"❄️", parentId:parent.id});
    const {note: nested} = await api.create(...scope, child.id, {title:"冰湖", content:"笔记本恢复", tags:["冬"]});
    await api.deleteNotebook(...scope, parent.id);
    assert.deepEqual((await peer.list(...scope, {})).snapshot, results[0].snapshot);
    const [entry] = (await peer.listTrash(...scope)).trash;
    assert.deepEqual(entry.note, nested);
    return {parent, child, nested, entry};
  });
  await session("bootstrap", async ({api, call}) => {
    const {parent, child, nested, entry} = branch;
    const before = (await call(read)).data;
    const invalid = {...before.state, deletedBooks:[{...child, parentId:"bad"}]};
    assert.equal((await call({kind:"commit", revision:before.revision, state:invalid})).error, "invalid_parameters");
    assert.deepEqual((await call(read)).data, before);
    const {note: restored} = await api.restoreTrash(...scope, child.id, nested.id, {
      version:nested.version, deletedAt:entry.deletedAt, trashToken:entry.trashToken,
    });
    assert.notEqual(restored.version, nested.version);
    assert.deepEqual(restored, {...nested, version:restored.version});
    const {state} = (await call(read)).data;
    assert.deepEqual(state.books.slice(-2), [parent, child]);
    assert.equal(state.deletedBooks, undefined);
    assert.deepEqual(state.trash, []);
  });
  await session("first", async first => {
    assert.equal(await first.call(read, "https://example.invalid"), 403);
    assert.equal((await first.call({kind:"read", path:"other"})).error, "invalid_parameters");
    assert.equal((await first.call({kind:"sync"})).error, "invalid_parameters");
    assert.deepEqual((await first.call(read)).data, {revision:0, state:null});
    assert.equal((await first.call(initial)).data.revision, 1);
    await session("second", async second => {
      assert.notEqual(first.origin, second.origin);
      assert.equal(await first.call(read, second.origin), 403);
      assert.equal(await second.call(initial, first.origin), 403);
      assert.deepEqual((await second.call(read)).data, {revision:0, state:null});
      assert.equal((await second.call({...initial, state:{...state, notes:[other]}})).data.revision, 1);
      assert.deepEqual((await second.api.get(...scope, book, note.id)).note, other);
      assert.deepEqual((await first.api.get(...scope, book, note.id)).note, note);
    });
  });
  await session("first", async ({call, api}) => {
    assert.deepEqual((await call(read)).data, {revision:1, state});
    assert.equal((await call(initial)).error, "version_conflict");
    const invalid = { ...state, notes: [{...note, title:" "}] };
    assert.equal((await call({kind:"commit", revision:1, state:invalid})).error, "invalid_parameters");
    assert.deepEqual((await call(read)).data, {revision:1, state});

    const {notebook} = await api.createNotebook(...scope, {title:"归档"});
    await api.moveNote(...scope, {notebookId:book, noteId:note.id, expectedVersion:note.version, targetNotebookId:notebook.id});
    const {note:moved} = await api.get(...scope, notebook.id, note.id);
    await api.delete(...scope, moved);
  });
  const recovered = await session("first", async ({api, call}) => {
    const {trash} = await api.listTrash(...scope);
    assert.equal(trash.length, 1);
    const entry = trash[0];
    const expected = {version:entry.note.version, deletedAt:entry.deletedAt, trashToken:entry.trashToken};
    const before = await call(read);
    for (const stale of [undefined, {...expected, trashToken:undefined}, {...expected, trashToken:"stale"}]) {
      await assert.rejects(api.restoreTrash(...scope, entry.notebookId, note.id, stale), {code:"version_conflict"});
      await assert.rejects(api.purgeTrash(...scope, entry.notebookId, note.id, stale), {code:"version_conflict"});
    }
    assert.deepEqual(await call(read), before);
    const {note:restored} = await api.restoreTrash(...scope, entry.notebookId, note.id, expected);
    assert.equal(restored.content, note.content);
    assert.deepEqual(restored.tags, note.tags);
    assert.deepEqual(restored.previousNotebookIds, [book]);
    return restored;
  });
  const latest = await session("first", async ({api, peer, call}) => {
    assert.deepEqual((await api.get(...scope, recovered.notebookId, note.id)).note, recovered);
    assert.deepEqual((await api.get(...scope, book, note.id)).note, recovered);
    await assert.rejects(api.save(...scope, {...recovered, notebookId: book, content: "旧位置"}), {code:"version_conflict"});
    await assert.rejects(api.delete(...scope, {...recovered, notebookId: book}), {code:"version_conflict"});
    assert.deepEqual((await api.listTrash(...scope)).trash, []);
    const writes = await Promise.allSettled([
      api.save(...scope, {...recovered, content: "窗口一", tags: ["一"]}),
      peer.save(...scope, {...recovered, content: "窗口二", tags: ["二"]}),
    ]);
    assert.deepEqual(writes.map(result => result.status).sort(), ["fulfilled", "rejected"]);
    assert.equal(writes.find(result => result.status === "rejected").reason.code, "version_conflict");
    const saved = writes.find(result => result.status === "fulfilled").value.note;
    const before = (await call(read)).data;
    for (const version of [recovered.version, undefined]) {
      await assert.rejects(api.save(...scope, {...recovered, version, content: "离线草稿"}), {code:"version_conflict"});
    }
    assert.deepEqual((await call(read)).data, before);
    return saved;
  });
  await session("first", async ({api}) => {
    assert.deepEqual((await api.get(...scope, latest.notebookId, note.id)).note, latest);
  });
  await session("second", async ({api}) => {
    assert.deepEqual((await api.get(...scope, book, note.id)).note, other);
    assert.deepEqual((await api.listTrash(...scope)).trash, []);
  });
  const markdown = '---\ntitle: "中文笔记"\ntags: ["2026","a # b"]\n---\n\n# 回读\n\n';
  const imported = await session("first", async ({api}) => {
    const {note: copy} = await api.importMarkdown(...scope, latest.notebookId, "renamed.MARKDOWN", markdown);
    assert.notEqual(copy.id, latest.id);
    assert.equal(copy.title, "中文笔记");
    assert.deepEqual(copy.tags, ["2026", "a # b"]);
    assert.equal(copy.content, "\n# 回读\n\n");
    return copy;
  });
  await session("first", async ({api}) => {
    assert.deepEqual((await api.get(...scope, imported.notebookId, imported.id)).note, imported);
    assert.deepEqual((await api.get(...scope, latest.notebookId, latest.id)).note, latest);
  });
  const files = [new File(["[[散步/路线]]"], "索引.md"), new File([markdown], "路线.md")];
  Object.defineProperty(files[0], "webkitRelativePath", { value: "周末/索引.md" });
  Object.defineProperty(files[1], "webkitRelativePath", { value: "周末/散步/路线.md" });
  const library = await session("library", async ({api, peer, call}) => {
    await api.list(...scope, {});
    const before = (await call(read)).data;
    const preview = await api.importFolder(...scope, files);
    assert.deepEqual((await call(read)).data, before);
    await peer.importFolder(...scope, files, preview.digest);
    const saved = (await call(read)).data;
    assert.equal(saved.revision, before.revision + 1);
    assert.equal(saved.state.books.length, 3);
    assert.equal(saved.state.notes.length, 3);
    const [index, route] = saved.state.notes;
    assert.equal(index.content, "[散步/路线](zicode-note://" + route.notebookId + "/" + route.id + ")");
    assert.equal(route.title, "中文笔记");
    assert.deepEqual(route.tags, ["2026", "a # b"]);
    assert.deepEqual(saved.state.notes[2], before.state.notes[0]);
    await assert.rejects(api.importFolder(...scope, files, preview.digest), {code:"invalid_parameters"});
    const reviewed = await api.importFolder(...scope, files);
    const result = await api.importFolder(...scope, files, reviewed.digest, "skip");
    assert.equal(result.skippedNotes, 2);
    assert.deepEqual((await call(read)).data, saved);
    return saved;
  });
  await session("library", async ({call}) => {
    assert.deepEqual((await call(read)).data, library);
  });
  const text = await session("library", async ({api, peer, call}) => {
    const file = new File([Buffer.from("\ufeff第一行\r\n第二行\n", "utf16le")], "小记.txt");
    const {notebookId} = library.state.notes[1];
    const report = await api.importExternal(...scope, file);
    assert.equal(report.targetNotebooks.find(row => row.id === notebookId).title, "周末 / 散步");
    const {note} = await peer.importExternal(...scope, file, report.digest, notebookId);
    assert.equal(note.notebookId, notebookId);
    assert.equal(note.content, "第一行\r\n第二行\n");
    const saved = (await call(read)).data;
    assert.equal(saved.revision, library.revision + 1);
    assert.deepEqual(saved.state.books, library.state.books);
    assert.deepEqual(saved.state.notes.slice(1), library.state.notes);
    await assert.rejects(api.importExternal(...scope, file, report.digest, notebookId), {code:"invalid_parameters"});
    assert.deepEqual((await call(read)).data, saved);
    return saved;
  });
  // Reopen SQLite between operations. Keep the same ID and reject a stale
  // confirmation even when the new content now matches the file exactly.
  const original = text.state.notes[0];
  let snapshot = text;
  for (const mode of ["merge", "overwrite"]) {
    snapshot = await session("library", async ({api, peer, call}) => {
      assert.deepEqual((await call(read)).data, snapshot);
      const file = new File(["## " + mode], "小记.md");
      const {digest} = await api.importExternal(...scope, file);
      const target = original.notebookId;
      const result = await peer.importExternal(...scope, file, digest, target, mode);
      assert.equal(result.note.id, original.id);
      assert.equal(result.note.notebookId, target);
      assert.equal(result.note.content, mode === "merge" ? original.content + "\n\n## merge" : "## overwrite");
      const saved = (await call(read)).data;
      assert.equal(saved.revision, snapshot.revision + 1);
      assert.deepEqual(saved.state.books, text.state.books);
      assert.deepEqual(saved.state.notes, [result.note, ...text.state.notes.slice(1)]);
      await assert.rejects(api.importExternal(...scope, file, digest, target, mode), {code:"invalid_parameters"});
      return saved;
    });
  }
  const relocated = await session("library", async ({api, call}) => {
    assert.deepEqual((await call(read)).data, snapshot);
    // Import two namesakes and move the linked note into just one of them.
    const files = ["苏州", "杭州"].map(city => {
      const file = new File([city], "中文笔记.md");
      Object.defineProperty(file, "webkitRelativePath", { value: "旅行/" + city + "/散步/中文笔记.md" });
      return file;
    });
    const preview = await api.importFolder(...scope, files);
    await api.importFolder(...scope, files, preview.digest);
    const before = (await call(read)).data;
    const { state: { books, notes } } = before;
    const parent = books.find(book => book.title === "杭州");
    const dest = books.find(book => book.title === "散步" && book.parentId === parent.id);
    const route = library.state.notes[1];
    await api.moveNote(...scope, { notebookId: route.notebookId, noteId: route.id,
      expectedVersion: route.version, targetNotebookId: dest.id });
    const saved = (await call(read)).data;
    assert.equal(saved.revision, before.revision + 1);
    assert.deepEqual(saved.state.books, books);
    const others = list => list.filter(note => note.id !== route.id);
    assert.deepEqual(others(saved.state.notes), others(notes));
    return { saved, dest };
  });
  await session("library", async ({api, call}) => {
    assert.deepEqual((await call(read)).data, relocated.saved);
    const route = library.state.notes[1];
    const { note } = await api.get(...scope, route.notebookId, route.id);
    assert.equal(note.notebookId, relocated.dest.id);
    assert.equal(note.content, route.content);
  });
  console.log("Verified note size boundaries, concurrent first open, isolated hosts, restart persistence, conflict protection, move, nested trash recovery, Markdown import, library append, merge, overwrite and move across namesake notebooks");
} finally {
  assert.equal(dirname(directory), tempRoot);
  rmSync(directory, {recursive:true, force:true, maxRetries:5});
}
