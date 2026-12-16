import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_FILES, dragHasFiles, droppedFiles, fileIcon, isPicture, sizeText, skippedText } from "../web/attach.ts";

test("pictures are told apart from other files", () => {
  for (const t of ["image/png", "image/jpeg", "image/gif", "image/webp"]) assert.ok(isPicture({ type: t }), t);
  for (const t of ["image/svg+xml", "image/heic", "application/pdf", "text/csv", ""]) assert.ok(!isPicture({ type: t }), t);
});

test("sizes read like the Files app", () => {
  assert.equal(sizeText(20), "20B");
  assert.equal(sizeText(1536), "1.5KB");
  assert.equal(sizeText(250 * 1024), "250KB");
  assert.equal(sizeText(3.2 * 1024 ** 2), "3.2MB");
  assert.equal(sizeText(48 * 1024 ** 2), "48MB");
});

test("a file's icon comes from its extension", () => {
  assert.equal(fileIcon("보고서.PDF"), "📕");
  assert.equal(fileIcon("명단.csv"), "📊");
  assert.equal(fileIcon("backup.tar.gz"), "🗜");
  assert.equal(fileIcon("main.py"), "📄");
  assert.equal(fileIcon("noext"), "📎");
});

test("what was skipped is said in plain words", () => {
  assert.equal(skippedText({ folders: [], tooBig: [], extra: 0 }), null);
  assert.match(skippedText({ folders: ["docs"], tooBig: [], extra: 0 })!, /폴더는 올릴 수 없습니다\(docs\).*압축/);
  assert.match(skippedText({ folders: [], tooBig: ["a.iso", "b.iso", "c.iso"], extra: 0 })!, /90MB.*a\.iso, b\.iso 외/);
  assert.match(skippedText({ folders: [], tooBig: [], extra: 3 })!, new RegExp(`${MAX_FILES}개까지.*3개`));
});

const item = (kind: string, file: unknown, dir?: string) => ({ kind, getAsFile: () => file, webkitGetAsEntry: () => (dir ? { isDirectory: true, name: dir } : { isDirectory: false, name: "x" }) });

test("a drop is split into files and folders (a folder cannot be read as a file)", () => {
  const a = { name: "a.txt" }, b = { name: "b.pdf" };
  const dt = { items: [item("file", a), item("string", null), item("file", null, "src"), item("file", b)], files: [] } as unknown as DataTransfer;
  const d = droppedFiles(dt);
  assert.deepEqual(d.files, [a, b]);
  assert.deepEqual(d.folders, ["src"]);
  // Browsers without items fall back to files.
  assert.deepEqual(droppedFiles({ items: [], files: [a] } as unknown as DataTransfer).files, [a]);
});

test("only a drag that carries files is taken (not a card or some text)", () => {
  assert.ok(dragHasFiles({ dataTransfer: { types: ["Files"] } as unknown as DataTransfer }));
  assert.ok(!dragHasFiles({ dataTransfer: { types: ["text/plain", "application/x-agent"] } as unknown as DataTransfer }));
  assert.ok(!dragHasFiles({ dataTransfer: null }));
});
