import { B, agents, assert, browser, check, storageState } from "./lib.mjs";

/** Phone-only layout: the keyboard, 글자 크기, fields at 16px, the usage table and the filter bar. Runs once per window size (desktop, desktop dark, phone) on the shared page `p`. */
export default async function ({ p, w, h, label, dark }) {
  if (agents.length) {
    if (w <= 900) await check(`${label}: with the keyboard open the message box sits right above it, and the app fills the screen again after`, async () => {
      const { defaultBrowserType, ...phone } = (await import("playwright-core")).devices["iPhone 15 Pro"];
      const ctx = await browser.newContext({ storageState,  ...phone, viewport: { width: w, height: h } });
      const v = await ctx.newPage();
      await v.goto(B + "/"); await v.waitForSelector(".app-shell");
      await v.goto(B + `/#/agent/${agents[0].hostId}/${agents[0].agentId}`);
      await v.waitForSelector(".composer textarea");
      const at = (kb) => v.evaluate(async (kb) => {
        // A keyboard of kb px: the visual viewport shrinks, the layout viewport does not (as on iOS).
        Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => innerHeight - kb });
        visualViewport.dispatchEvent(new Event("resize"));
        await new Promise((r) => setTimeout(r, 80));
        const c = document.querySelector(".composer").getBoundingClientRect();
        return { kb: document.documentElement.dataset.keyboard ?? null, composerBottom: Math.round(c.bottom), shell: Math.round(document.querySelector(".app-shell").getBoundingClientRect().height), visible: Math.round(visualViewport.height) };
      }, kb);
      const open = await at(340);
      assert(open.kb === "1" && open.composerBottom <= open.visible + 1 && open.shell <= open.visible + 1, `keyboard open: ${JSON.stringify(open)}`);
      const closed = await at(0);
      assert(closed.kb === null && closed.composerBottom >= h - 1 && closed.shell >= h - 1, `keyboard closed: ${JSON.stringify(closed)}`);
      await ctx.close();
    });
  }
  if (agents.length) {
    if (w <= 900) await check(`${label}: at every 글자 크기 the chat reaches the bottom of the screen`, async () => {
      const { defaultBrowserType, ...phone } = (await import("playwright-core")).devices["iPhone 15 Pro"];
      for (const scale of [0.9, 1.1]) {
        const ctx = await browser.newContext({ storageState,  ...phone, viewport: { width: w, height: h } });
        const v = await ctx.newPage();
        await v.goto(B + "/"); await v.waitForSelector(".app-shell");
        await v.evaluate((s) => { const k = "agent-hub:prefs"; const p = JSON.parse(localStorage.getItem(k) || "{}"); p.scale = s; localStorage.setItem(k, JSON.stringify(p)); }, scale);
        await v.goto(B + `/#/agent/${agents[0].hostId}/${agents[0].agentId}`); await v.reload();
        await v.waitForSelector(".composer textarea"); await v.waitForTimeout(500);
        // Chromium reports rects on screen, zoom included: the app must end at the screen's bottom edge.
        const r = await v.evaluate(() => { const z = parseFloat(document.documentElement.style.zoom) || 1; const shell = document.querySelector(".app-shell").getBoundingClientRect(); return { z, bottom: Math.round(shell.bottom), vh: innerHeight }; });
        assert(r.z === scale && Math.abs(r.bottom - r.vh) <= 2, `scale ${scale}: app ends at ${r.bottom}px of ${r.vh}px`);
        await ctx.close();
      }
    });
  }
  if (agents.length) {
    if (w <= 900) await check(`${label}: the usage table is one card per account, nothing cut off at the right`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
      await v.route("**/api/usage", (r) => r.fulfill({ json: { hosts: [{ hostId: "x", label: "집", providers: [{ providerId: "claude", displayName: "Claude (me@example.com)", status: "ok", planLabel: "Pro", windows: [{ id: "s", label: "Session", usedPct: 94, resetsAt: null }, { id: "w", label: "Weekly", usedPct: 40, resetsAt: null }, { id: "m", label: "Monthly", usedPct: 10, resetsAt: null }], balances: [], details: [] }] }] } }));
      await v.goto(B + "/#/usage"); await v.waitForSelector(".usage-tbl td.uw");
      const r = await v.evaluate(() => ({ right: Math.max(...[...document.querySelectorAll(".usage-tbl td")].map((e) => e.getBoundingClientRect().right)), vw: innerWidth, labels: [...document.querySelectorAll(".usage-tbl td.uw")].map((e) => e.dataset.label) }));
      assert(r.right <= r.vw + 1, `cells end at ${r.right} of ${r.vw}`);
      assert(["5시간", "주간", "월간"].every((l) => r.labels.includes(l)), `labels: ${r.labels.join(",")}`);
      await v.close();
    });
  }
  if (agents.length) {
    if (w <= 900) await check(`${label}: the filter bar is one row (search, 필터, 선택); 필터 opens the selects`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
      await v.goto(B + "/"); await v.waitForSelector(".toolbar .search");
      const rows = () => v.evaluate(() => new Set([...document.querySelectorAll(".toolbar > *")].filter((e) => e.getBoundingClientRect().height).map((e) => Math.round(e.getBoundingClientRect().top))).size);
      assert((await rows()) === 1, `rows: ${await rows()}`);
      await v.locator(".toolbar .filters-toggle").click();
      assert(await v.locator(".toolbar select[aria-label='정렬']").isVisible(), "필터 shows the selects");
      await v.close();
    });
  }
  if (agents.length) {
    if (w <= 900) await check(`${label}: no input is under 16px on screen, even with small text (iOS would zoom in)`, async () => {
      const z = await browser.newPage({ storageState, viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
      await z.goto(B + "/"); await z.waitForSelector(".app-shell");
      await z.evaluate(() => { const pr = JSON.parse(localStorage.getItem("agent-hub:prefs") || "{}"); pr.scale = 0.9; localStorage.setItem("agent-hub:prefs", JSON.stringify(pr)); localStorage.setItem("agent-hub:scratch", JSON.stringify({ open: true })); });
      const small = [];
      for (const r of ["#/", `#/agent/${agents[0].hostId}/${agents[0].agentId}`, "#/favorites", "#/notes", "#/settings", "#/new"]) {
        await z.goto(B + "/" + r); await z.reload(); await z.waitForTimeout(1200);
        small.push(...(await z.evaluate(() => { const zoom = Number(getComputedStyle(document.documentElement).zoom || 1); return [...document.querySelectorAll("textarea, input:not([type=checkbox]):not([type=file]), select")].filter((e) => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) * zoom < 15.9).map((e) => `${location.hash} ${e.getAttribute("placeholder") || e.tagName}`); })));
      }
      await z.close();
      assert(!small.length, `small inputs: ${small.slice(0, 5).join(", ")}`);
    });
  }
  if (agents.length) {
    if (w <= 900) await check(`${label}: with the keyboard open the chat fits the visible area`, async () => {
      const k = await browser.newPage({ storageState, viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
      await k.addInitScript(() => {
        // A visualViewport we can shrink like the iOS keyboard does.
        const vv = new EventTarget();
        vv.height = innerHeight; vv.width = innerWidth; vv.offsetTop = 0; vv.scale = 1;
        Object.defineProperty(window, "visualViewport", { value: vv });
        window.__keyboard = (open) => { vv.height = open ? innerHeight - 330 : innerHeight; vv.dispatchEvent(new Event("resize")); };
      });
      await k.goto(B + "/"); await k.waitForSelector(".app-shell");
      await k.goto(B + `/#/agent/${agents[0].hostId}/${agents[0].agentId}`);
      await k.waitForSelector(".composer textarea");
      await k.evaluate(() => window.__keyboard(true));
      await k.waitForTimeout(200);
      const r = await k.evaluate(() => ({ flag: document.documentElement.dataset.keyboard, bottom: document.querySelector(".composer").getBoundingClientRect().bottom, vh: window.visualViewport.height, docW: document.documentElement.scrollWidth, vw: innerWidth }));
      assert(r.flag === "1" && Math.abs(r.bottom - r.vh) <= 4, `message box bottom ${r.bottom} vs visible ${r.vh}`);
      assert(r.docW <= r.vw, `page wider than the screen: ${r.docW} > ${r.vw}`);
      await k.evaluate(() => window.__keyboard(false));
      await k.waitForTimeout(200);
      assert(!(await k.evaluate(() => document.documentElement.dataset.keyboard)), "keyboard flag stuck");
      await k.close();
    });
  }
}
