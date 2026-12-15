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
  await a.getByLabel("Message Hirelens AI").fill("Test history: platform engineer jobs");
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

// Deleting on one device removes the chat everywhere, and an old copy on another device can't bring it back.
test("a chat deleted on the computer disappears from the phone and never comes back", async ({ browser }) => {
  const signIn = async (page: import("@playwright/test").Page) => {
    await page.goto("/login/");
    await page.getByLabel("Email").fill("test.delete@example.com");
    await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
    await page.waitForURL(/localhost:3000\/$/);
  };
  const title = "Test delete: data engineer jobs";
  const pc = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await signIn(pc);
  await pc.getByLabel("Message Hirelens AI").fill(title);
  await pc.getByRole("button", { name: "Send" }).click();
  await expect(pc.getByRole("button", { name: title }).first()).toBeVisible();
  await pc.waitForTimeout(1000);

  // The phone opens the app and caches the chat.
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await phoneCtx.newPage();
  await signIn(phone);
  await phone.getByRole("button", { name: "Open menu" }).click();
  await expect(phone.getByRole("button", { name: title }).first()).toBeVisible();
  await phone.getByRole("button", { name: title }).first().click();
  await expect(phone.getByRole("button", { name: /Job ID/ }).first()).toBeVisible();

  // Delete it on the computer.
  await pc.getByRole("button", { name: `Options for chat: ${title}` }).first().click();
  await pc.getByRole("menuitem", { name: "Delete" }).click();
  await pc.getByRole("menuitem", { name: "Delete" }).click();
  await expect(pc.getByRole("button", { name: title })).toHaveCount(0);
  await pc.waitForTimeout(800);

  // The phone comes back to the app: the chat is gone there too, and stays gone after reloads.
  await phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await phone.getByRole("button", { name: "Open menu" }).click().catch(() => undefined);
  await expect(phone.getByRole("button", { name: title })).toHaveCount(0, { timeout: 10_000 });
  await phone.reload();
  await pc.reload();
  await pc.waitForTimeout(1500);
  await expect(pc.getByRole("button", { name: title })).toHaveCount(0);
  await phoneCtx.close();
});

test("messages: time, copy and edit on hover; copy on replies", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.actions@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Message Hirelens AI").fill("Test actions: react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: /Job ID/ }).first()).toBeVisible();

  const mine = page.getByRole("log", { name: "Conversation" }).getByText("Test actions: react developer jobs").first();
  await mine.hover();
  await expect(page.getByText("just now").first()).toBeVisible();
  await page.getByRole("button", { name: "Copy", exact: true }).first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Test actions: react developer jobs");
  await page.screenshot({ path: "test-results/message-actions.png" });

  await page.getByRole("button", { name: "Copy reply" }).last().click();
  expect((await page.evaluate(() => navigator.clipboard.readText())).length).toBeGreaterThan(5);

  await mine.hover();
  await page.getByRole("button", { name: "Edit" }).first().click();
  await page.getByLabel("Edit message").fill("Test actions: python developer jobs");
  await page.getByRole("button", { name: "Send edited message" }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.getByText("Test actions: python developer jobs")).toBeVisible();
  await expect(log.getByText("Test actions: react developer jobs")).toHaveCount(0);
  // The chat keeps one copy in recents, renamed after the edited first message.
  await expect(page.getByRole("button", { name: "Test actions: python developer jobs" }).first()).toBeVisible({ timeout: 10_000 });
});
