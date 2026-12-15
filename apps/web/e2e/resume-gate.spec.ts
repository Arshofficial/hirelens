import { expect, test } from "@playwright/test";

// Without a resume, every job action brings the user back to "Start with your resume".
test("no resume: job actions and connectors lead to adding a resume", async ({ page, context }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.noresume@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  // They chose to just chat first.
  await page.getByRole("button", { name: "Just chat for now" }).click();
  await expect(page.getByRole("region", { name: "Add your resume" })).toHaveCount(0);

  await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  const tabs = context.pages().length;
  // Match and employer-site buttons are hidden for now (SHOW_EXTRA_ACTIONS); only Apply with AI shows.
  for (const action of ["Apply with AI"]) {
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await page.getByRole("tab", { name: "Chat" }).click();
    if (!(await page.getByRole("button", { name: /Job ID/ }).first().isVisible())) {
      await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
      await page.getByRole("button", { name: "Send" }).click();
    }
    await page.getByRole("button", { name: /Job ID/ }).first().click();
    await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: action }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Add your resume" })).toBeVisible();
  }
  expect(context.pages().length).toBe(tabs); // the employer site didn't open

  // My matches without a resume opens Documents (with its upload).
  await page.getByRole("button", { name: "My matches" }).first().click();
  await expect(page.getByRole("dialog", { name: "Your documents" })).toBeVisible();
  await page.getByRole("dialog", { name: "Your documents" }).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  // Connectors wait for the resume.
  await page.getByRole("button", { name: "Account" }).first().click();
  const account = page.getByRole("dialog", { name: "Account" });
  await expect(account.getByRole("button", { name: "Connect ChatGPT" })).toHaveCount(0);
  await account.getByRole("button", { name: "Add your resume" }).click();
  await expect(page.getByRole("region", { name: "Add your resume" })).toBeVisible();
});
