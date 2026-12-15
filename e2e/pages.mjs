import { readFileSync } from "node:fs";
import { join } from "node:path";
import { B, agents, api, assert, browser, check, root, sleep, storageState } from "./lib.mjs";

/** Every page opens; wiki, 자동화, patch notes, hosts, providers, 테마 색. Runs once per window size (desktop, desktop dark, phone) on the shared page `p`. */
export default async function ({ p, w, h, label, dark }) {
  await check(`${label}: every page opens without errors`, async () => {
    for (const route of ["#/", "#/favorites", "#/notes", "#/ideas", "#/wiki", "#/usage", "#/hosts", "#/settings", "#/new"]) {
      await p.goto(B + "/" + route);
      await p.waitForTimeout(700);
      assert(!(await p.locator(".error-boundary, .crash").count()), `${route} crashed`);
      if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/page-${route.replace(/[#/]/g, "") || "list"}-${label.replace(/\s/g, "-")}.png` });
    }
    if (process.env.E2E_SHOTS && agents.length) {
      await p.goto(B + `/#/agent/${agents[0].hostId}/${agents[0].agentId}`);
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${process.env.E2E_SHOTS}/page-agent-${label.replace(/\s/g, "-")}.png` });
      await p.goto(B + `/#/?open=${encodeURIComponent(agents[0].hostId)}/${encodeURIComponent(agents[0].agentId)}`);
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${process.env.E2E_SHOTS}/page-pane-${label.replace(/\s/g, "-")}.png` });
    }
    assert(!p.errors.length, `page errors: ${p.errors.join(" | ")}`);
  });
  await check(`${label}: wiki create, link and backlink`, async () => {
    await api("POST", "/api/records/wiki", { title: `대상 ${label}`, content: "본문" });
    await api("POST", "/api/records/wiki", { title: `출발 ${label}`, content: `[[대상 ${label}]] 참고` });
    await p.goto(B + `/#/wiki/${encodeURIComponent(`대상-${label.replace(/\s/g, "-")}`)}`);
    await p.waitForTimeout(800);
    assert((await p.locator(".rec-backlinks").innerText()).includes(`출발 ${label}`), "backlink missing");
  });
  await check(`${label}: 자동화 settings add a schedule and a saved prompt`, async () => {
    await p.goto(B + "/#/settings");
    await p.waitForSelector(".automation");
    await p.locator(".automation input[aria-label='지시 이름']").fill(`테스트 ${label}`);
    await p.locator(".automation textarea").last().fill("테스트를 돌리고 결과만 알려줘");
    await p.locator(".automation button:text-is('지시 추가')").click();
    await p.waitForTimeout(600);
    const cfg = await api("GET", "/api/automation");
    assert(cfg.snippets.some((x) => x.title === `테스트 ${label}`), "saved prompt not stored");
  });
  if (agents.length) {
    if (!dark) await check(`${label}: patch notes show the hub and Paseo tabs`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h } });
      await v.route("**/api/patchnotes/paseo", (r) => r.fulfill({ json: { latest: "9.9.9", releases: [{ tag: "v9.9.9", version: "9.9.9", date: "2026-12-08T00:00:00Z", body: "### Fixed\n- Something got fixed", url: "https://example.com/r" }], fetchedAt: null, stale: false, error: null } }));
      await v.goto(B + "/"); await v.waitForSelector(".app-shell");
      await v.goto(B + "/#/patchnotes"); await v.waitForSelector(".note-release");
      const src = readFileSync(join(root, "web/patchnotes.ts"), "utf8");
      const newest = src.match(/version: "([^"]+)"/)[1], [y, m, d] = src.match(/date: "(\d{4})-(\d{2})-(\d{2})"/).slice(1).map(Number);
      const first = await v.locator(".note-release summary").first().innerText();
      // Like the Paseo tab: version, the day (2026. 12. 15.), a GitHub release link.
      assert(first.includes(`v${newest}`) && first.includes(`${y}. ${m}. ${d}.`), `hub notes first: ${first}`);
      const link = await v.locator(".note-release summary a.note-link").first().getAttribute("href");
      assert(link.endsWith(`/releases/tag/v${newest}`), link);
      await v.getByRole("tab", { name: "Paseo" }).click();
      await v.waitForSelector("text=Something got fixed");
      assert((await v.locator(".note-release summary").first().innerText()).includes("v9.9.9"), "paseo release title");
      await v.close();
    });
  }
  if (agents.length) {
    await check(`${label}: 테마 색 changes the accent and is kept after a reload`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h }, colorScheme: dark ? "dark" : "light" });
      await v.goto(B + "/"); await v.waitForSelector(".app-shell");
      await v.goto(B + "/#/settings"); await v.waitForSelector(".accent-picker");
      const accent = () => v.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--hk-color-accent-bg").trim());
      const before = await accent();
      await v.locator(".accent-picker label", { hasText: "세이지" }).click();
      await v.waitForTimeout(200);
      assert((await v.evaluate(() => document.documentElement.dataset.accent)) === "sage", "data-accent=sage");
      const after = await accent();
      assert(after && after !== before, `accent color changed (${before} → ${after})`);
      await v.reload(); await v.waitForSelector(".app-shell"); await v.waitForTimeout(300);
      assert((await v.evaluate(() => document.documentElement.dataset.accent)) === "sage", "kept after reload");
      await v.goto(B + "/#/settings"); await v.waitForSelector(".accent-picker");
      await v.locator(".accent-picker label", { hasText: "클래식 블루" }).click(); await v.waitForTimeout(200);
      assert((await v.evaluate(() => document.documentElement.dataset.accent)) === undefined, "classic has no attribute");
      await v.close();
    });
  }
  if (agents.length) {
    if (!dark) await check(`${label}: a new hub release is marked 새 on the patch notes menu until opened`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h } });
      await v.goto(B + "/"); await v.waitForSelector(".app-shell");
      await v.evaluate(() => localStorage.setItem("agent-hub:patchnotes-seen", JSON.stringify({ id: "11/01|older" })));
      await v.goto(B + "/#/settings"); await v.reload(); await v.waitForSelector(".app-shell");
      if (w <= 900) await v.click("[data-hk-action=nav-toggle]");
      const item = v.locator("a.hk-nav__item", { hasText: "패치노트" });
      await item.waitFor();
      assert(/새/.test(await item.innerText()), "badge shown for an unseen release");
      await item.click(); await v.waitForSelector(".note-release");
      await v.waitForTimeout(300);
      if (w <= 900) await v.click("[data-hk-action=nav-toggle]");
      assert(!/새/.test(await v.locator("a.hk-nav__item", { hasText: "패치노트" }).innerText()), "badge gone after opening");
      await v.close();
    });
  }
  if (agents.length) {
    if (w > 900 && !dark) await check(`${label}: hosts page can check every host's versions`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h } });
      await v.route("**/api/patchnotes/paseo", (r) => r.fulfill({ json: { latest: "9.9.9", releases: [], fetchedAt: null, stale: false, error: null } }));
      await v.route("**/api/hosts/*/info", (r) => r.fulfill({ json: { version: "1.0.0", startedAt: null, relay: false, tailscale: null, providers: [{ provider: "codex", available: true, version: "1.2.3", canUpdate: true }] } }));
      await v.route("**/api/hosts/*/maintain", (r) => r.fulfill({ json: { result: { status: "available", versions: ["1.3.0"] } } }));
      await v.goto(B + "/"); await v.waitForSelector(".app-shell");
      await v.goto(B + "/#/hosts"); await v.waitForSelector(".host-updates");
      const btn = v.getByRole("button", { name: "전체 확인" });
      await btn.waitFor(); await v.waitForFunction(() => !document.querySelector(".host-updates button[disabled]"), null, { timeout: 15_000 });
      await btn.click();
      await v.waitForSelector(".host-updates-row");
      const text = await v.locator(".host-updates").innerText();
      assert(/Paseo v1\.0\.0/.test(text) && /→ v9\.9\.9/.test(text) && /codex/.test(text) && /→ 1\.3\.0/.test(text), text);
      await v.close();
    });
  }
  if (agents.length) {
    await check(`${label}: hosts page shows the link's response time`, async () => {
      for (let i = 0; i < 20 && !(await api("GET", "/api/state")).hosts[0]?.health?.latencyMs; i++) await sleep(500);
      await p.goto(B + "/#/hosts");
      await p.waitForSelector(".host-health");
      const t = await p.locator(".host-health").first().innerText();
      assert(/응답 \d+ms/.test(t) && /연결/.test(t), `health line: ${t}`);
      if (process.env.E2E_SHOTS) await p.locator(".host-card").first().screenshot({ path: `${process.env.E2E_SHOTS}/host-${label.replace(/\s/g, "-")}.png` });
    });
  }
  if (agents.length) {
    await check(`${label}: 프로바이더 새로고침 lists the models again`, async () => {
      await p.goto(B + "/#/hosts");
      await p.locator(".host-card button:text-is('프로바이더 새로고침')").first().click();
      await p.waitForSelector(".host-providers", { timeout: 60_000 });
      const t = await p.locator(".host-providers").first().innerText();
      assert(/Kiro[^·]* \d+/.test(t), `after refresh: ${t}`);
    });
  }
}
