import { test } from "node:test";
import assert from "node:assert/strict";
import { DraftStore, type Uploader } from "../web/pages/agent/drafts.ts";
import type { Prepared } from "../web/images.ts";

type Call = { file: File; progress: (n: number) => void; finish: (id?: string) => void; fail: (m: string) => void; aborted: boolean };

/** An uploader the test drives by hand: each call waits until the test finishes or fails it. */
function fakeUploader() {
  const calls: Call[] = [];
  const upload: Uploader = (_h, _a, file, progress) => {
    let finish!: (id?: string) => void, fail!: (m: string) => void;
    const done = new Promise<{ id: string; fileName: string; mimeType: string; size: number }>((resolve, reject) => {
      finish = (id = `up_${calls.length}`) => resolve({ id, fileName: file.name, mimeType: file.type, size: file.size });
      fail = (m) => reject(new Error(m));
    });
    const call: Call = { file, progress, finish, fail, aborted: false };
    calls.push(call);
    return { done, abort: () => { call.aborted = true; fail("abort"); void done.catch(() => {}); } };
  };
  return { upload, calls };
}
const file = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: "text/plain" });
const tick = () => new Promise((r) => setTimeout(r, 0));
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
const to = { hostId: "h1", agentId: "a1" };

test("files go up one at a time, in order, with nobody looking at the chat", async () => {
  const { upload, calls } = fakeUploader();
  const store = new DraftStore(upload);
  store.addFiles("h1:a1", to, [file("a.txt"), file("b.txt")]);
  await tick();
  assert.equal(calls.length, 1, "the second waits for the first");
  assert.deepEqual(store.get("h1:a1").files.map((f) => f.state), ["uploading", "waiting"]);
  assert.ok(store.anyBusy());
  calls[0].progress(5);
  assert.equal(store.badge("h1:a1"), "25%", "5 of 20 bytes, in steps of 5");
  calls[0].finish();
  await tick();
  assert.equal(calls.length, 2);
  calls[1].finish();
  await tick();
  assert.deepEqual(store.get("h1:a1").files.map((f) => [f.name, f.state]), [["a.txt", "done"], ["b.txt", "done"]]);
  assert.ok(!store.anyBusy());
  assert.equal(store.badge("h1:a1"), "");
});

test("another chat has its own files and its own line", async () => {
  const { upload, calls } = fakeUploader();
  const store = new DraftStore(upload);
  store.addFiles("h1:a1", to, [file("one.txt")]);
  store.addFiles("h1:a2", { hostId: "h1", agentId: "a2" }, [file("two.txt")]);
  await tick();
  assert.equal(calls.length, 2, "two chats upload side by side");
  assert.deepEqual(store.get("h1:a1").files.map((f) => f.name), ["one.txt"]);
  assert.deepEqual(store.get("h1:a2").files.map((f) => f.name), ["two.txt"]);
  store.clearFiles("h1:a1");
  assert.deepEqual(store.get("h1:a2").files.map((f) => f.name), ["two.txt"], "clearing one chat leaves the other");
});

test("the same object comes back until something changes (React re-renders only then)", () => {
  const store = new DraftStore(fakeUploader().upload);
  const a = store.get("h1:a1");
  assert.equal(store.get("h1:a1"), a);
  let heard = 0;
  store.subscribe(() => heard++);
  store.addFiles("h1:a1", to, [file("a.txt")]);
  assert.notEqual(store.get("h1:a1"), a);
  assert.ok(heard >= 1);
  const b = store.get("h1:a1");
  store.setOriginal("h1:a1", false);
  assert.equal(store.get("h1:a1"), b, "no change, no new object");
});

test("a file taken out is skipped while it waits and cancelled while it goes up", async () => {
  const { upload, calls } = fakeUploader();
  const store = new DraftStore(upload);
  store.addFiles("h1:a1", to, [file("a.txt"), file("b.txt"), file("c.txt")]);
  await tick();
  const [a, b] = store.get("h1:a1").files;
  store.removeFile("h1:a1", b.key);
  store.removeFile("h1:a1", a.key);
  await tick();
  assert.ok(calls[0].aborted, "the one going up is cancelled");
  assert.equal(calls.length, 2, "b was skipped, c goes up");
  assert.equal(calls[1].file.name, "c.txt");
  assert.deepEqual(store.get("h1:a1").files.map((f) => f.name), ["c.txt"]);
});

test("too big and too many are turned away and counted", () => {
  const store = new DraftStore(fakeUploader().upload);
  const huge = { name: "huge.iso", size: 91 * 1024 * 1024, type: "" } as File;
  const skipped = store.addFiles("h1:a1", to, [huge, ...Array.from({ length: 12 }, (_, i) => file(`f${i}.txt`))]);
  assert.deepEqual(skipped.tooBig, ["huge.iso"]);
  assert.equal(skipped.extra, 2);
  assert.equal(store.get("h1:a1").files.length, 10);
});

test("a failed upload can be tried again, and the others are not held up", async () => {
  const { upload, calls } = fakeUploader();
  const store = new DraftStore(upload);
  store.addFiles("h1:a1", to, [file("a.txt"), file("b.txt")]);
  await tick();
  calls[0].fail("호스트가 파일을 받지 못했습니다.");
  await tick();
  assert.equal(store.get("h1:a1").files[0].state, "error");
  assert.equal(store.get("h1:a1").files[0].error, "호스트가 파일을 받지 못했습니다.");
  calls[1].finish();
  await tick();
  store.retryFile("h1:a1", store.get("h1:a1").files[0].key);
  await tick();
  calls[2].finish();
  await tick();
  assert.deepEqual(store.get("h1:a1").files.map((f) => f.state), ["done", "done"]);
});

test("uploaded files come back after a reload, for as long as the hub remembers them", async () => {
  const { upload, calls } = fakeUploader();
  const kv = memory();
  const now = 1_000_000;
  const store = new DraftStore(upload, kv, () => now);
  store.addFiles("h1:a1", to, [file("명단.csv", 20), file("slow.zip", 20)]);
  await tick();
  calls[0].finish("up_a");
  await tick();
  // The second is still going up: only finished files are kept.
  const saved = JSON.parse(kv.m.get("agent-hub:draft-files:h1:a1")!);
  assert.deepEqual(saved.files.map((f: { name: string; info: { id: string } }) => [f.name, f.info.id]), [["명단.csv", "up_a"]]);

  const reloaded = new DraftStore(fakeUploader().upload, kv, () => now + 3_600_000);
  const back = reloaded.get("h1:a1").files;
  assert.deepEqual(back.map((f) => [f.name, f.state, f.info?.id, f.file]), [["명단.csv", "done", "up_a", undefined]]);
  reloaded.retryFile("h1:a1", back[0].key);
  assert.equal(reloaded.get("h1:a1").files[0].state, "done", "no bytes to try again with: it stays as it is");

  const late = new DraftStore(fakeUploader().upload, kv, () => now + 12 * 3_600_000);
  assert.deepEqual(late.get("h1:a1").files, [], "the hub has forgotten it by then");
  assert.equal(kv.m.has("agent-hub:draft-files:h1:a1"), false);
});

test("after sending, or when the hub says it forgot them, nothing stale is kept", async () => {
  const { upload, calls } = fakeUploader();
  const kv = memory();
  const store = new DraftStore(upload, kv);
  store.addFiles("h1:a1", to, [file("a.txt")]);
  await tick();
  calls[0].finish();
  await tick();
  assert.ok(kv.m.has("agent-hub:draft-files:h1:a1"));
  store.expireDone("h1:a1", "사라졌습니다");
  assert.deepEqual(store.get("h1:a1").files.map((f) => [f.state, f.error]), [["error", "사라졌습니다"]]);
  assert.equal(kv.m.has("agent-hub:draft-files:h1:a1"), false);
  store.clearFiles("h1:a1");
  assert.deepEqual(store.get("h1:a1").files, []);
});

test("pictures stay with the chat too", () => {
  const store = new DraftStore(fakeUploader().upload);
  const pic = { mimeType: "image/png", data: "AA==", url: "data:image/png;base64,AA==", thumb: "", shrunk: true, file: file("p.png") } as unknown as Prepared;
  store.setImages("h1:a1", (l) => [...l, pic]);
  store.setOriginal("h1:a1", true);
  assert.equal(store.get("h1:a1").images.length, 1);
  assert.equal(store.get("h1:a1").original, true);
  assert.equal(store.get("h1:a2").images.length, 0);
  store.clearImages("h1:a1");
  assert.deepEqual([store.get("h1:a1").images.length, store.get("h1:a1").original], [0, false]);
});
