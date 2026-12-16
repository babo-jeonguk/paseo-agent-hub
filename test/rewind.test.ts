import { test } from "node:test";
import assert from "node:assert/strict";
import { toAgentView } from "../server/views.ts";
import { withAdded } from "../web/compose.ts";

const raw = (capabilities?: Record<string, boolean>) => ({ id: "a1", provider: "claude", status: "idle", cwd: "/x", createdAt: "t", updatedAt: "t", capabilities });

test("what an agent can be taken back is what its provider says (nothing when the host does not say)", () => {
  assert.deepEqual(toAgentView("h", raw({ supportsRewindConversation: true, supportsRewindFiles: true, supportsRewindBoth: true })).rewind, { conversation: true, files: true, both: true });
  assert.deepEqual(toAgentView("h", raw({ supportsRewindConversation: true, supportsRewindFiles: false, supportsRewindBoth: false })).rewind, { conversation: true, files: false, both: false }, "Codex: the conversation only");
  assert.deepEqual(toAgentView("h", raw({ supportsStreaming: true })).rewind, { conversation: false, files: false, both: false }, "Kiro");
  assert.deepEqual(toAgentView("h", raw()).rewind, { conversation: false, files: false, both: false }, "an older host");
});

test("text added to the message box goes after the draft, after a blank line", () => {
  assert.equal(withAdded("", "고칠 글"), "고칠 글");
  assert.equal(withAdded("   \n", "고칠 글"), "고칠 글", "a draft of only blanks is no draft");
  assert.equal(withAdded("쓰던 글", "고칠 글"), "쓰던 글\n\n고칠 글");
  assert.equal(withAdded("쓰던 글\n\n", "고칠 글"), "쓰던 글\n\n고칠 글", "no stacking of blank lines");
});
