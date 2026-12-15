import { B, agents, api, assert, check } from "./lib.mjs";

/** 즐겨찾기 에이전트: who hears about each, and the row with the last reply. Runs after the chat checks (the reply is loaded by then). */
export default async function ({ p, label }) {
  if (agents.length) {
    await check(`${label}: each favorite picks who hears about it (알릴 곳)`, async () => {
      await api("PUT", "/api/favorites/config", { notify: true, routes: [] });
      // agents[1] goes in the chat tabs; it must not be a favorite (the groups stay apart).
      await api("PUT", `/api/hosts/${agents[1].hostId}/agents/${agents[1].agentId}/favorite`, { on: true });
      await api("PUT", "/api/boards/controller", { hostId: agents[1].hostId, agentId: agents[1].agentId });
      const boards = await api("GET", "/api/boards");
      assert(!boards.favorites.includes(`${agents[1].hostId}:${agents[1].agentId}`) && boards.controllers.includes(`${agents[1].hostId}:${agents[1].agentId}`), `groups mixed: ${JSON.stringify(boards)}`);
      await p.goto(B + "/#/favorites");
      await p.waitForSelector(".fav-rows li");
      const first = p.locator(".fav-rows li").first();
      await first.locator(".fav-expand").click();
      const chatName = await first.locator(".fav-detail select[aria-label='알릴 에이전트'] optgroup[label='대화창 에이전트'] option").first().innerText();
      assert(chatName.length > 0, "the chat agent is not offered as a receiver");
      await first.locator(".fav-detail select[aria-label='알릴 에이전트']").selectOption({ label: chatName });
      await p.waitForTimeout(600);
      await first.locator(".fav-detail .fav-kinds button:text-is('작업 끝남')").click();
      await p.waitForTimeout(600);
      const cfg = await api("GET", "/api/favorites/config");
      assert(cfg.routes.length === 1 && cfg.routes[0].kinds.finished === false && cfg.routes[0].kinds.error === true, `routes: ${JSON.stringify(cfg.routes)}`);
      assert(/→/.test(await first.locator(".fav-host").innerText()), "row does not show where it goes");
      await p.locator(".fav-switch input").uncheck();
      await p.waitForTimeout(500);
      assert((await api("GET", "/api/favorites/config")).notify === false, "switch did not turn off");
      const titles = await p.locator(".fav-rows .fav-title").allInnerTexts();
      assert(!titles.some((t) => t.trim() === chatName.trim()), `the chat agent shows in the favorites list: ${titles}`);
      await api("PUT", "/api/favorites/config", { notify: true, routes: [] });
      await api("DELETE", `/api/boards/controllers/${encodeURIComponent(`${agents[1].hostId}:${agents[1].agentId}`)}`, {});
      if (process.env.E2E_SHOTS) await p.locator(".fav-list").screenshot({ path: `${process.env.E2E_SHOTS}/favorites-${label.replace(/\s/g, "-")}.png` });
    });
  }
  if (agents.length) {
    await check(`${label}: favorites row expands with the last reply`, async () => {
      await p.goto(B + "/#/favorites");
      // The check above may have left the first row open (kept per browser): open it only if it is not.
      const expand = p.locator(".fav-expand").first();
      if ((await expand.getAttribute("aria-expanded")) !== "true") await expand.click();
      await p.waitForSelector(".fav-detail .fav-reply");
      await p.waitForTimeout(1200);
      assert((await p.locator(".fav-detail .fav-reply").innerText()).trim().length > 0, "no reply shown");
    });
  }
}
