import { expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

// Inside the Android app: Apply with AI hands the job link, the details and the resume PDF to the native apply browser.
test("Android app: Apply with AI opens the in-app apply browser with details and resume, then marks it applied", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36 HireLensApp/0.1",
  });
  // Stand-in for the native plugin: records what it was given and reports "I submitted it".
  await ctx.addInitScript(() => {
    (window as unknown as Record<string, unknown>).Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        ApplyBrowser: {
          open: async (o: { url: string; fill: string }) => {
            (window as unknown as Record<string, unknown>).__opened = { url: o.url, fill: JSON.parse(o.fill) };
            return { applied: true };
          },
        },
      },
    };
  });
  const page = await ctx.newPage();
  await page.goto("/login/");
  await page.getByLabel("Email").fill(`test.android.${Date.now()}@example.com`);
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Android.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(["Test Androidcandidate", "test.android@example.com | +91 90000 22222", "- Built React apps with Node.js and PostgreSQL."]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 45_000 });
  const titles = await flow.locator("div.rounded-xl p.font-medium").allTextContents();
  expect(titles.some((t) => /Live Apply|Apply yourself|Apply with (ChatGPT|Claude)/.test(t))).toBe(false);
  await flow.getByRole("button", { name: "Open and fill the form" }).click();
  await expect(flow.getByText(/In your tracker as applied/)).toBeVisible({ timeout: 60_000 });
  const opened = await page.evaluate(() => (window as unknown as { __opened: { url: string; fill: { fields: Record<string, string>; resume: { name: string; mimeType: string; base64: string }; coverNote: string } } }).__opened);
  expect(opened.url).toMatch(/^https?:\/\//);
  expect(opened.fill.fields.email).toBe("test.android@example.com");
  expect(opened.fill.coverNote.length).toBeGreaterThan(20);
  expect(opened.fill.resume.mimeType).toBe("application/pdf");
  expect(Buffer.from(opened.fill.resume.base64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
  await ctx.close();
});
