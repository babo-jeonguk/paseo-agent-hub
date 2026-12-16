import { test } from "node:test";
import assert from "node:assert/strict";
import { roomFor } from "../server/memory.ts";

const MB = 1024 * 1024;

test("a big body is taken only when the container has room for about twice its size", () => {
  // 1 GiB container, hub at 320 MB: 90 MB needs ~180 MB more, well within 90% of the limit.
  assert.ok(roomFor(90 * MB, 320 * MB, 1024 * MB));
  // 384 MiB container, hub at 317 MB: a 20 MB file fits, 90 MB does not.
  assert.ok(!roomFor(90 * MB, 317 * MB, 384 * MB));
  assert.ok(!roomFor(20 * MB, 317 * MB, 384 * MB), "the old limit was already tight at the hub's peak");
  assert.ok(roomFor(20 * MB, 217 * MB, 384 * MB));
  // The edge: 100 + 2 x 400 is exactly 90% of 1000, and one byte more is not.
  assert.ok(roomFor(400, 100, 1000));
  assert.ok(!roomFor(401, 100, 1000));
  // Not in a container: no limit, no worry.
  assert.ok(roomFor(90 * MB, 4000 * MB, null));
});
