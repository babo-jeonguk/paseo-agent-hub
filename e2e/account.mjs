import { chromium } from "playwright-core";
import { B, assert, check, exe, storageState, token } from "./lib.mjs";

// Last, because setting the account signs out the session every check above shares.
{
  const b1 = await chromium.launch({ executablePath: exe });
  await check("설정 → 계정 sets 아이디·비밀번호; then the login page asks for them, and the token still works", async () => {
    const v = await b1.newPage({ storageState, viewport: { width: 1280, height: 900 } });
    await v.goto(B + "/#/settings"); await v.waitForSelector(".account-panel");
    const form = v.locator(".account-panel");
    await form.locator("input[autocomplete=username]").fill("e2e-admin");
    await form.locator("input[autocomplete=new-password]").nth(0).fill("long enough secret");
    await form.locator("input[autocomplete=new-password]").nth(1).fill("long enough secret");
    await form.locator("button", { hasText: "정하기" }).click();
    // The save's own message (not "이 기기" in the device list), so the new cookie is in before the reload.
    await v.waitForSelector(".account-panel .ok-text:has-text('저장했습니다')");
    await v.reload(); await v.waitForSelector(".app-shell", { timeout: 10_000 }); // this browser stays signed in
    await v.close();
    const fresh = await b1.newPage();
    await fresh.goto(B + "/"); await fresh.waitForSelector("input[autocomplete=username]");
    await fresh.fill("input[autocomplete=username]", "e2e-admin");
    await fresh.fill("input[autocomplete=current-password]", "wrong password!!");
    await fresh.keyboard.press("Enter"); await fresh.waitForTimeout(700);
    assert(/아이디 또는 비밀번호가 맞지 않습니다/.test(await fresh.locator("body").innerText()), "wrong password refused");
    await fresh.fill("input[autocomplete=current-password]", "long enough secret");
    await fresh.keyboard.press("Enter"); await fresh.waitForSelector(".app-shell", { timeout: 10_000 });
    await fresh.close();
    const old = await b1.newPage({ storageState });
    await old.goto(B + "/"); await old.waitForSelector("input[autocomplete=username]", { timeout: 10_000 });
    await old.locator(".login-switch").click();
    await old.fill("input[type=password]", token); await old.keyboard.press("Enter");
    await old.waitForSelector(".app-shell", { timeout: 10_000 });
    await old.close();
  });
  await check("패스키: add one in 설정 → 계정 (a virtual authenticator stands in for Face ID), then sign in with it", async () => {
    // Browsers refuse passkeys on an IP address: this check uses localhost.
    const L = B.replace("127.0.0.1", "localhost");
    const ctx = await b1.newContext({ viewport: { width: 1280, height: 900 } });
    const v = await ctx.newPage();
    const cdp = await ctx.newCDPSession(v);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await v.goto(L + "/"); await v.waitForSelector("input[autocomplete=username]");
    assert((await v.locator(".passkey-login").count()) === 0, "no passkey button before one exists");
    await v.fill("input[autocomplete=username]", "e2e-admin"); await v.fill("input[autocomplete=current-password]", "long enough secret");
    await v.keyboard.press("Enter"); await v.waitForSelector(".app-shell", { timeout: 10_000 });
    await v.goto(L + "/#/settings"); await v.waitForSelector(".passkeys");
    await v.locator(".passkeys button", { hasText: "패스키 추가" }).click();
    await v.waitForSelector(".passkey-list li, .passkeys .error", { timeout: 10_000 }).catch(() => {});
    const err = await v.locator(".passkeys .error").innerText().catch(() => "");
    assert(!err, `adding a passkey: ${err}`);
    await v.waitForSelector(".passkey-list li", { timeout: 5_000 });
    // Sign out, then back in with the passkey only.
    await ctx.clearCookies();
    await v.goto(L + "/"); await v.waitForSelector(".passkey-login", { timeout: 10_000 });
    await v.locator(".passkey-login").click();
    await v.waitForSelector(".app-shell", { timeout: 10_000 });
    const s = await v.evaluate(() => fetch("./api/session").then((r) => r.json()));
    assert(s.authenticated && s.passkeys, `session after passkey: ${JSON.stringify(s)}`);
    // A replayed answer is refused (the challenge is used once).
    const replay = await v.evaluate(async () => (await fetch("./api/passkeys/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response: { id: "x", rawId: "x", type: "public-key", response: { clientDataJSON: btoa(JSON.stringify({ challenge: "old" })), authenticatorData: "", signature: "" }, clientExtensionResults: {} } }) })).status);
    assert(replay === 401, `forged answer: ${replay}`);
    await ctx.close();
  });
  await b1.close();
}
