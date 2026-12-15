import { expect, test } from "@playwright/test";

// Recents: every chat has a "…" menu (visible on touch screens) to rename or delete it.
test("rename and delete a chat from the menu on a phone", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto("/login/");
  await page.getByLabel("Email").fill(`test.chatmenu.${Date.now()}@example.com`);
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Message Hirelens AI").fill("Test platform engineer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/Results for/i).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Open menu" }).click();
  const options = page.getByRole("button", { name: /Options for chat: Test platform engineer/i }).first();
  await expect(options).toBeVisible(); // no hover needed on a phone
  await options.click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("Chat name").fill("Test Renamed Chat");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("region", { name: "Recents" }).getByRole("button", { name: "Test Renamed Chat", exact: true })).toBeVisible();

  // The new name survives a reload (saved to the account).
  await page.reload();
  const recents = page.getByRole("region", { name: "Recents" });
  if (!(await recents.isVisible().catch(() => false))) await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("region", { name: "Recents" }).getByRole("button", { name: "Test Renamed Chat", exact: true })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Options for chat: Test Renamed Chat" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click(); // confirm
  await expect(page.getByRole("region", { name: "Recents" }).getByRole("button", { name: "Test Renamed Chat", exact: true })).toHaveCount(0);
  await ctx.close();
});
