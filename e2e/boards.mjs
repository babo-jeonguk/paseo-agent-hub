import { B, agents, assert, browser, check, storageState } from "./lib.mjs";

/** Group boxes and cards: 크기 and 정렬. Runs once per window size (desktop, desktop dark, phone) on the shared page `p`. */
export default async function ({ p, w, h, label, dark }) {
  if (agents.length) {
    if (agents.length && !dark) await check(`${label}: 크기 makes the cards small, medium or large, and is kept after a reload`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h } });
      await v.goto(B + "/#/"); await v.waitForSelector(".board .agent-card", { timeout: 15_000 });
      if (w <= 900) await v.locator(".filters-toggle").click();
      const size = v.locator("select[aria-label='카드 크기']");
      const measure = () => v.evaluate(() => { const c = document.querySelector(".board .agent-card").getBoundingClientRect(); const b = document.querySelector(".board-flow > .board").getBoundingClientRect(); return { h: Math.round(c.height), box: Math.round(b.width), body: getComputedStyle(document.querySelector(".board .agent-card-body")).display, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }; });
      assert((await size.inputValue()) === "medium", "중간 by default");
      const medium = await measure();
      const shot = async (n) => { if (process.env.E2E_SHOTS) await v.screenshot({ path: `${process.env.E2E_SHOTS}/cards-${n}-${label.replace(/\s/g, "-")}.png` }); };
      await shot("medium");
      await size.selectOption("small"); await v.waitForTimeout(200); const small = await measure(); await shot("small");
      await size.selectOption("large"); await v.waitForTimeout(200); const large = await measure();
      assert(small.h < medium.h && medium.h < large.h, `heights ${small.h} < ${medium.h} < ${large.h}`);
      assert(small.body === "none" && medium.body !== "none", "작게 hides the preview");
      if (w > 900) assert(large.box >= 380 && small.box < medium.box && medium.box < large.box, `box widths small ${small.box}, medium ${medium.box}, large ${large.box}`);
      assert(![small, medium, large].some((m) => m.hscroll), "no sideways scroll");
      await shot("large");
      await v.reload(); await v.waitForSelector(".board .agent-card");
      assert(Math.abs((await measure()).h - large.h) <= 1, "크게 kept after a reload");
      await v.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.endsWith("prefs")); const p = JSON.parse(localStorage.getItem(k)); delete p.cardSize; localStorage.setItem(k, JSON.stringify(p)); });
      await v.close();
    });
  }
  if (agents.length) {
    if (agents.length > 1 && !dark) await check(`${label}: 정렬 orders the cards in a box, and dragging a card switches to 직접 정한 순서`, async () => {
      const v = await browser.newPage({ storageState, viewport: { width: w, height: h } });
      await v.goto(B + "/"); await v.waitForSelector(".board .agent-card");
      // Phones fold the selects behind 필터.
      if (await v.locator(".toolbar .filters-toggle").isVisible()) await v.locator(".toolbar .filters-toggle").click();
      const sortSel = v.locator(".toolbar select[aria-label='정렬']");
      assert((await sortSel.inputValue()) === "manual", "starts at 직접 정한 순서");
      assert((await v.locator(".order-reset").count()) === 0, "no 최근순 button");
      const titles = () => v.locator(".board.unmapped .agent-card .agent-card-title").allInnerTexts();
      await sortSel.selectOption("name"); await v.waitForTimeout(300);
      const byName = await titles();
      assert(byName.length >= 2 && [...byName].sort((a, b) => a.localeCompare(b, "ko")).join("|") === byName.join("|"), `name order: ${byName.join(" | ")}`);
      await sortSel.selectOption("recent"); await v.waitForTimeout(200);
      assert((await v.evaluate(() => JSON.parse(localStorage.getItem("agent-hub:prefs")).cardSort)) === "recent", "kept in prefs");
      // Drag the last card to the top of its box: the sort becomes 직접 정한 순서.
      const cards = v.locator(".board.unmapped .agent-card");
      await cards.last().dragTo(cards.first(), { targetPosition: { x: 20, y: 5 } });
      await v.waitForTimeout(800);
      assert((await sortSel.inputValue()) === "manual", `after a drag: ${await sortSel.inputValue()}`);
      await v.close();
    });
  }
}
