import { expect, test } from "@playwright/test";

// Losing the connection mid-session: nothing the user typed or changed is lost, and it all syncs once back.
test("offline: banner, kept message, queued delete that syncs when back online", async ({ browser }) => {
  const signIn = async (page: import("@playwright/test").Page) => {
    await page.goto("/login/");
    await page.getByLabel("Email").fill("test.offline@example.com");
    await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
    await page.waitForURL(/localhost:3000\/$/);
  };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await signIn(page);
  const title = "Test offline: backend engineer jobs";
  await page.getByLabel("Message Hirelens AI").fill(title);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: title }).first()).toBeVisible();
  await page.waitForTimeout(1000); // saved on the server

  // The connection drops.
  await ctx.setOffline(true);
  await expect(page.getByText(/You're offline\. Your chats and work are saved on this device/)).toBeVisible();

  // A message sent now stays in the box instead of vanishing.
  const box = page.getByLabel("Message Hirelens AI");
  await box.fill("Test offline: remote roles please");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("Test offline: remote roles please");
  await expect(page.getByText(/Your message is kept here/)).toBeVisible();

  // Deleting a chat offline works on screen and waits to sync.
  await page.getByRole("button", { name: `Options for chat: ${title}` }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: `Options for chat: ${title}` })).toHaveCount(0);
  await expect(page.getByText(/1 change waiting/)).toBeVisible();

  // Back online: the waiting change is sent, the message can go.
  await ctx.setOffline(false);
  await expect(page.getByText(/Back online/)).toBeVisible();
  await expect(page.getByText(/You're offline/)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("");
  await expect(page.getByRole("log").getByText("Test offline: remote roles please")).toBeVisible();

  // Another device never sees the deleted chat.
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await signIn(other);
  await expect(other.getByRole("button", { name: "Options for chat: Test offline: remote roles please" }).first()).toBeAttached();
  await expect(other.getByRole("button", { name: `Options for chat: ${title}` })).toHaveCount(0);
  await ctx.close();
});

// A half-typed message survives a reload.
test("the message being typed survives a reload", async ({ page }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.draft@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Message Hirelens AI").fill("Test draft: data analyst roles in Pune");
  await page.reload();
  await expect(page.getByLabel("Message Hirelens AI")).toHaveValue("Test draft: data analyst roles in Pune");
});
