import { test } from "node:test";
import assert from "node:assert/strict";
import { UploadRegistry, safeFileName, safeMime } from "../server/uploads.ts";
import { HeldStore, attachmentOptions, type UploadedFile } from "../server/stores.ts";
import { ThumbStore } from "../server/thumbs.ts";
import { memoryStorage } from "./helpers.ts";

const file = (id: string): UploadedFile => ({ type: "uploaded_file", id, fileName: `${id}.csv`, mimeType: "text/csv", size: 20, path: `/home/u/.paseo/uploads/${id}/${id}.csv` });

test("file names lose folders and control characters, and stay short", () => {
  assert.equal(safeFileName("../../etc/passwd"), "passwd");
  assert.equal(safeFileName("C:\\Users\\a\\명단 테스트.csv"), "명단 테스트.csv");
  assert.equal(safeFileName("a\u0000b\nc.txt"), "abc.txt");
  assert.equal(safeFileName("..."), "file");
  assert.equal(safeFileName(".env"), "env");
  assert.equal(safeFileName(""), "file");
  const long = safeFileName(`${"가".repeat(200)}.pdf`);
  assert.ok(Buffer.byteLength(long) <= 120 && long.endsWith(".pdf"), long);
});

test("a MIME type is kept only when it looks like one", () => {
  assert.equal(safeMime("Application/PDF"), "application/pdf");
  assert.equal(safeMime("text/csv"), "text/csv");
  assert.equal(safeMime("<script>"), "application/octet-stream");
  assert.equal(safeMime(undefined), "application/octet-stream");
});

test("a message can only carry files this hub uploaded for that agent, and only for a while", () => {
  const reg = new UploadRegistry();
  reg.add("h1", "a1", file("u1"), 1_000);
  assert.deepEqual(reg.resolve("h1", "a1", ["u1"], 2_000).map((f) => f.id), ["u1"]);
  assert.throws(() => reg.resolve("h1", "a2", ["u1"], 2_000), /다시 올려/, "another agent's file");
  assert.throws(() => reg.resolve("h2", "a1", ["u1"], 2_000), /다시 올려/, "another host's file");
  assert.throws(() => reg.resolve("h1", "a1", ["../x"], 2_000), /다시 올려/, "made-up id");
  assert.throws(() => reg.resolve("h1", "a1", ["u1"], 1_000 + 13 * 3_600_000), /다시 올려/, "after 12 hours");
  for (let i = 0; i < 600; i++) reg.add("h1", "a1", file(`n${i}`), 5_000);
  assert.throws(() => reg.resolve("h1", "a1", ["u1"], 6_000), /다시 올려/, "the oldest are forgotten past 500");
  assert.equal(reg.resolve("h1", "a1", ["n599"], 6_000).length, 1);
});

test("pictures and files go to Paseo as images and attachments, with one message id", () => {
  assert.deepEqual(attachmentOptions(undefined), {});
  assert.deepEqual(attachmentOptions({ messageId: "m" }), {});
  assert.deepEqual(attachmentOptions({ messageId: "m", files: [file("u1")] }), { messageId: "m", attachments: [file("u1")] });
  assert.deepEqual(attachmentOptions({ messageId: "m", images: [{ data: "AA==", mimeType: "image/png" }], files: [file("u1")] }), {
    messageId: "m",
    images: [{ data: "AA==", mimeType: "image/png" }],
    attachments: [file("u1")],
  });
});

test("a held message keeps its files, also when it has no pictures", () => {
  const saves: unknown[] = [];
  const held = new HeldStore((items) => saves.push(JSON.parse(JSON.stringify(items))));
  held.load({});
  held.add("h1", "a1", "see the file", { files: [file("u1")], messageId: "m1" });
  held.add("h1", "a1", "plain");
  const [first, second] = held.list("h1", "a1");
  assert.equal(first.files?.[0].id, "u1");
  assert.equal(first.messageId, "m1");
  assert.equal(second.files, undefined);
  const reloaded = new HeldStore(() => {});
  reloaded.load(saves.at(-1) as never);
  assert.equal(reloaded.list("h1", "a1")[0].files?.[0].path, file("u1").path, "survives a restart");
});

test("the names of attached files are kept per message, and forgotten with the oldest messages", async () => {
  const storage = memoryStorage();
  const store = new ThumbStore(storage, 2);
  await store.load();
  await store.putFiles("m1", [{ fileName: "a.csv", size: 20, mimeType: "text/csv" }]);
  await store.put("m2", ["data:image/jpeg;base64,AA=="]);
  assert.deepEqual(await store.getFiles(["m1", "m2", "none"]), { m1: [{ fileName: "a.csv", size: 20, mimeType: "text/csv" }] });
  assert.deepEqual(Object.keys(await store.get(["m1", "m2"])), ["m2"]);
  await store.putFiles("m3", [{ fileName: "b.pdf", size: 5, mimeType: "application/pdf" }]);
  assert.deepEqual(await store.getFiles(["m1", "m3"]), { m3: [{ fileName: "b.pdf", size: 5, mimeType: "application/pdf" }] }, "m1 is the oldest and dropped");
  assert.equal(storage.data.get("files-m1"), null);
});

import Fastify from "fastify";
import { Readable } from "node:stream";
import { MAX_UPLOAD_BYTES, uploadsRoutes } from "../server/routes/uploads.ts";

/** The upload route with a stand-in host that stores nothing and says what it was given. */
async function uploadApp() {
  const registry = new UploadRegistry();
  const given: Array<{ size: number; name: string; mime: string; head: string }> = [];
  const app = Fastify();
  const ctx = {
    uploads: registry,
    manager: {
      agents: () => [{ hostId: "h1", id: "a1" }],
      connection: () => ({
        uploadFile: async (bytes: Uint8Array, name: string, mime: string) => {
          given.push({ size: bytes.byteLength, name, mime, head: Buffer.from(bytes.slice(0, 8)).toString() });
          return { type: "uploaded_file" as const, id: `upload_${given.length}`, fileName: name, mimeType: mime, size: bytes.byteLength, path: `/h/uploads/upload_${given.length}/${name}` };
        },
      }),
    },
  };
  await uploadsRoutes(app, ctx as never);
  return { app, registry, given };
}
const url = (q = "name=a.csv&type=text%2Fcsv", agent = "a1") => `/api/hosts/h1/agents/${agent}/upload?${q}`;
const bin = { "content-type": "application/octet-stream" };

test("an upload reaches the host whole, with a safe name, and can then be attached by id", async () => {
  const { app, registry, given } = await uploadApp();
  const body = Buffer.from("id,name\n1,Kim\n");
  const res = await app.inject({ method: "POST", url: url("name=..%2F..%2Fetc%2F%EB%AA%85%EB%8B%A8.csv&type=text%2Fcsv"), headers: bin, payload: body });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { id: "upload_1", fileName: "명단.csv", mimeType: "text/csv", size: body.length });
  assert.deepEqual(given[0], { size: body.length, name: "명단.csv", mime: "text/csv", head: "id,name\n" });
  assert.equal(registry.resolve("h1", "a1", ["upload_1"])[0].path.endsWith("명단.csv"), true);
  assert.throws(() => registry.resolve("h1", "other", ["upload_1"]), /다시 올려/);
});

test("a body that arrives in pieces without a length is read too", async () => {
  const { app, given } = await uploadApp();
  const pieces = Readable.from([Buffer.from("abc"), Buffer.from("def"), Buffer.from("ghi")]);
  const res = await app.inject({ method: "POST", url: url(), headers: bin, payload: pieces });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(given[0].size, 9);
});

test("empty files, unknown agents and files over the limit are refused before the host sees them", async () => {
  const { app, given } = await uploadApp();
  assert.equal((await app.inject({ method: "POST", url: url(), headers: bin, payload: Buffer.alloc(0) })).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: url(undefined, "nope"), headers: bin, payload: Buffer.from("x") })).statusCode, 404);
  const big = await app.inject({ method: "POST", url: url(), headers: bin, payload: Buffer.alloc(MAX_UPLOAD_BYTES + 1) });
  assert.equal(big.statusCode, 413);
  assert.match(big.json().message, /90MB/); // (index.ts turns this into {error})
  assert.equal(given.length, 0);
  assert.equal((await app.inject({ method: "POST", url: url(), headers: bin, payload: Buffer.alloc(MAX_UPLOAD_BYTES) })).statusCode, 200, "exactly the limit is fine");
});
