import assert from "node:assert/strict";
import { test } from "node:test";
import { listSubagents, subagentTimeline } from "../server/hostOps.ts";
import type { HostRef } from "../server/paseoShapes.ts";

const ref = (raw: object) => ({ raw, agents: new Map(), workspaces: new Map(), isWindows: false }) as unknown as HostRef;

test("subagents come newest first with only the fields the page uses", async () => {
  const h = ref({
    listProviderSubagents: async () => ({
      subagents: [
        { id: "a", provider: "claude", title: "먼저", description: null, status: "completed", createdAt: "2026-12-09T01:00:00Z", updatedAt: "2026-12-09T01:05:00Z", cwd: "/secret/path", toolCallId: "t1" },
        { id: "b", parentSubagentId: "a", provider: "claude", title: "나중", description: "설명", status: "running", createdAt: "2026-12-09T02:00:00Z", updatedAt: "2026-12-09T02:01:00Z" },
      ],
    }),
  });
  const list = await listSubagents(h, "parent");
  assert.deepEqual(list.map((s) => s.id), ["b", "a"]);
  assert.equal(list[0].parentSubagentId, "a");
  assert.equal(list[1].parentSubagentId, null);
  assert.ok(!("cwd" in list[1]) && !("toolCallId" in list[1]), "the working folder is not sent to the browser");
});

test("a subagent's conversation is passed on with its error, if any", async () => {
  const h = ref({ fetchProviderSubagentTimeline: async (_p: string, _s: string, o: { direction: string; limit: number }) => ({ rows: [{ item: { type: "assistant_message", text: String(o.limit) }, timestamp: "t", seq: 7 }], hasOlder: true, error: null }) });
  const page = await subagentTimeline(h, "p", "s", 150);
  assert.equal(page.entries[0].seq, 7);
  assert.equal(page.hasOlder, true);
  assert.equal(page.error, null);
  const none = await subagentTimeline(ref({ fetchProviderSubagentTimeline: async () => ({}) }), "p", "s", 10);
  assert.deepEqual(none, { entries: [], hasOlder: false, error: null });
});

test("the browser's media extensions are the ones the server serves", async () => {
  const { mediaMime } = await import("../server/hostOps.ts");
  const { IMAGE_PATH, VIDEO_PATH, AUDIO_PATH } = await import("../web/media.ts");
  const served = ["png", "jpg", "jpeg", "gif", "webp", "webm", "mp4", "m4v", "mov", "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac"];
  for (const ext of served) assert.ok(mediaMime(`a.${ext}`), `${ext} served`);
  for (const ext of served) assert.ok([IMAGE_PATH, VIDEO_PATH, AUDIO_PATH].some((r) => r.test(`a.${ext}`)), `${ext} shown`);
  for (const ext of ["webm", "mp4", "m4v", "mov"]) assert.ok(VIDEO_PATH.test(`a.${ext}`) && mediaMime(`a.${ext}`)!.startsWith("video/"));
  for (const ext of ["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac"]) assert.ok(AUDIO_PATH.test(`a.${ext}`) && mediaMime(`a.${ext}`)!.startsWith("audio/"));
  assert.equal(mediaMime("a.svg"), null, "never svg");
});
