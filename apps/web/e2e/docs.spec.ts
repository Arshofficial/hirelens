import { expect, test } from "@playwright/test";

test("docs and legal pages are public, and open inside the app", async ({ page, request }) => {
  // Public pages, no sign-in.
  await page.goto("/privacy/");
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who else handles it" })).toBeVisible();
  await page.getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { name: "Terms of use" })).toBeVisible();
  await page.goto("/docs/");
  await expect(page.getByRole("heading", { name: "8. The HireLens connector (MCP)" })).toBeVisible();

  // Files for AI tools.
  expect((await (await request.get("/llms.txt")).text())).toContain("# HireLens");
  expect((await (await request.get("/llms-full.txt")).text())).toContain("Terms of use");

  // Sign-up links to them.
  await page.goto("/login/");
  await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy/");

  // In the app: Docs & legal, with tabs.
  await page.getByLabel("Email").fill("test.docs@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByRole("button", { name: "Docs & legal" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "1. What HireLens is" })).toBeVisible();
  await dialog.getByRole("tab", { name: "Privacy" }).click();
  await expect(dialog.getByRole("heading", { name: "Your rights and controls" })).toBeVisible();
});
