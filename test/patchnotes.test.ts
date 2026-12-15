import assert from "node:assert/strict";
import { test } from "node:test";
import { olderThan, parseReleases } from "../server/patchnotes.ts";

test("older versions compare by number, not text", () => {
  assert.equal(olderThan("0.19.1", "0.20.2"), true);
  assert.equal(olderThan("0.20.2", "0.20.2"), false);
  assert.equal(olderThan("0.9.0", "0.10.0"), true);
  assert.equal(olderThan("0.21.0", "0.20.9"), false);
  assert.equal(olderThan(null, "0.20.2"), false);
});

test("only published stable releases are kept, newest first as given", () => {
  const list = parseReleases([
    { tag_name: "v0.20.2", published_at: "2026-12-08T00:00:00Z", body: "Fixed x", html_url: "https://github.com/getpaseo/paseo/releases/tag/v0.20.2" },
    { tag_name: "v0.21.0-beta.1", prerelease: true, published_at: "2026-12-09T00:00:00Z", body: "" },
    { tag_name: "v0.20.1", draft: true },
    { tag_name: "v0.20.0", published_at: "2026-12-07T00:00:00Z", body: "Added y" },
  ]);
  assert.deepEqual(list.map((r) => r.version), ["0.20.2", "0.20.0"]);
  assert.equal(list[1].url, "https://github.com/getpaseo/paseo/releases/tag/v0.20.0");
});

test("hub patch notes: newest first, one version each, real dates, the latest is package.json's version", async () => {
  const { HUB_NOTES } = await import("../web/patchnotes.ts");
  const pkg = JSON.parse((await import("node:fs")).readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(HUB_NOTES[0].version, pkg.version, "bump package.json with a new note");
  const versions = HUB_NOTES.map((n) => n.version);
  assert.equal(new Set(versions).size, versions.length, "no version twice");
  for (let i = 1; i < HUB_NOTES.length; i++) {
    assert.ok(olderThan(HUB_NOTES[i].version, HUB_NOTES[i - 1].version), `${HUB_NOTES[i].version} before ${HUB_NOTES[i - 1].version}`);
    assert.ok(HUB_NOTES[i].date <= HUB_NOTES[i - 1].date, `${HUB_NOTES[i].version} date`);
  }
  for (const n of HUB_NOTES) assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/, `v${n.version}: date as YYYY-MM-DD`);
});
