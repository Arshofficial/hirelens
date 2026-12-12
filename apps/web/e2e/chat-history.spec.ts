import { expect, test } from "@playwright/test";

// History belongs to the account: a second, empty browser signed in as the same user sees it.
test("chat history follows the account to another browser", async ({ browser }) => {
  const signIn = async (page: import("@playwright/test").Page) => {
    await page.goto("/login/");
    await page.getByLabel("Email").fill("test.history@example.com");
    await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
    await page.waitForURL(/localhost:3000\/$/);
  };

  const first = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const a = await first.newPage();
  await signIn(a);
  await a.getByLabel("Message HireLens").fill("Test history: platform engineer jobs");
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByRole("button", { name: /Job ID/ }).first()).toBeVisible();
  await expect(a.getByRole("button", { name: "Test history: platform engineer jobs" }).first()).toBeVisible();
  await a.waitForTimeout(1000); // let the save reach the server
  await first.close();

  const second = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // empty localStorage
  const b = await second.newPage();
  await signIn(b);
  const recent = b.getByRole("button", { name: "Test history: platform engineer jobs" }).first();
  await expect(recent).toBeVisible();
  await recent.click();
  await expect(b.getByRole("button", { name: /Job ID/ }).first()).toBeVisible();
  await second.close();
});
