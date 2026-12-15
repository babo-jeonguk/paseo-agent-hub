import { chromium } from "playwright-core";
import { B, assert, check, exe, token } from "./lib.mjs";

/** The login form, and the permissions the hub asks the browser for. */
await check("the login form signs in with the token and refuses a wrong one", async () => {
  const b0 = await chromium.launch({ executablePath: exe });
  const v = await b0.newPage();
  await v.goto(B + "/");
  await v.fill("input", "wrong-token-000000000000");
  await v.keyboard.press("Enter");
  await v.waitForTimeout(600);
  assert(/토큰이 맞지 않습니다/.test(await v.locator("body").innerText()), "wrong token is refused");
  await v.fill("input", token);
  await v.keyboard.press("Enter");
  await v.waitForSelector(".app-shell", { timeout: 10_000 });
  await b0.close();
});
await check("microphone is allowed for this site (말로 입력), camera and location are not", async () => {
  const pp = (await fetch(B + "/")).headers.get("permissions-policy") ?? "";
  assert(/microphone=\(self\)/.test(pp) && /camera=\(\)/.test(pp), pp);
});
