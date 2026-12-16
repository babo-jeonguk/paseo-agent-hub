import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../web", import.meta.url).pathname;
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : /\.(ts|tsx)$/.test(n) ? [join(dir, n)] : []));
/** Which top-level area a file is in: "pages", "components", or "web" for the modules beside them. */
const areaOf = (file: string) => relative(root, file).split("/")[0].replace(/\.(ts|tsx)$/, "") === "pages" ? "pages" : relative(root, file).includes("/") ? relative(root, file).split("/")[0] : "web";
const importsOf = (file: string) => [...readFileSync(file, "utf8").matchAll(/from "(\.[^"]*)"/g)].map((m) => join(file, "..", m[1]));

test("the web code depends one way: modules <- components <- pages (a component never reaches into a page)", () => {
  const bad: string[] = [];
  for (const file of files(root)) {
    const area = areaOf(file);
    if (file.endsWith("/main.tsx") || file.endsWith("/App.tsx") || file.endsWith("/terminals.tsx")) continue; // the app shell and its mount points
    for (const target of importsOf(file)) {
      const to = relative(root, target).startsWith("pages") ? "pages" : relative(root, target).startsWith("components") ? "components" : "web";
      if (area === "web" && to !== "web") bad.push(`${relative(root, file)} -> ${relative(root, target)}`);
      if (area === "components" && to === "pages") bad.push(`${relative(root, file)} -> ${relative(root, target)}`);
    }
  }
  assert.deepEqual(bad, []);
});
