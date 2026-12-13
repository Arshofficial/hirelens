import { expect, test } from "@playwright/test";

test("referral: share link pre-fills sign-up, code is checked, the referrer sees the sign-up", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Referrer gets a code.
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.referrer@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByRole("button", { name: "Invite & earn" }).first().click();
  const invite = page.getByRole("dialog", { name: "Invite & earn" });
  const code = (await invite.getByRole("region", { name: "Your referral code" }).locator("span.font-mono").textContent())!.trim();
  expect(code).toMatch(/^HLR-[2-9A-HJKMNP-Z]{6}$/);
  await invite.getByRole("button", { name: "Copy link" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain(`ref=${code}`);
  await page.screenshot({ path: "test-results/referral-invite.png" });

  // A friend opens the link in a fresh session.
  const friend = await context.browser()!.newContext();
  const f = await friend.newPage();
  await f.goto(link.replace(/^https?:\/\/[^/]+/, "http://localhost:3000"));
  await expect(f.getByLabel(/Referral code/)).toHaveValue(code);
  await expect(f.getByText("Code found.")).toBeVisible();
  await f.getByLabel(/Referral code/).fill("HLR-222222");
  await expect(f.getByText("Code not found.")).toBeVisible();
  await f.getByLabel("Email").fill("test.friend@example.com");
  await f.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await expect(f.getByText(/referral code wasn't found/i)).toBeVisible();
  await f.getByLabel(/Referral code/).fill(code.toLowerCase());
  await expect(f.getByText("Code found.")).toBeVisible();
  await expect(f.getByText(/referral code wasn't found/i)).toHaveCount(0);
  await f.screenshot({ path: "test-results/referral-signup.png" });
  await f.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await f.waitForURL(/localhost:3000\/$/);
  await f.getByRole("button", { name: "Invite & earn" }).first().click();
  await expect(f.getByText(`You joined with code ${code}.`)).toBeVisible();
  await friend.close();

  // The referrer sees one sign-up.
  await invite.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Invite & earn" }).first().click();
  await expect(page.getByRole("dialog", { name: "Invite & earn" }).getByText("Signed up with your code").locator("..").getByText("1")).toBeVisible();
});
