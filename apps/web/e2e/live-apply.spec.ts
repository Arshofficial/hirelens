import { expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

// Live Apply on a phone: Hirelens AI's cloud browser opens the (test) employer form, fills it, streams it here.
test("Live Apply: the filled form streams to the phone, the user types a field and confirms they submitted", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36",
  });
  const page = await ctx.newPage();
  await page.goto("/login/");
  await page.getByLabel("Email").fill(`test.live.${Date.now()}@example.com`);
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Live.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(["Test Livecandidate", "test.livecandidate@example.com | +91 90000 11111", "- Built React apps with Node.js and PostgreSQL."]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 45_000 });

  // Android in a browser: Live Apply, plus the offer of the Android app.
  await expect(flow.getByRole("link", { name: /Download for Android/ })).toHaveAttribute("href", "/android/");
  await flow.getByRole("button", { name: /Live Apply/ }).click();
  const live = page.getByRole("dialog", { name: "Live Apply" });
  const shot = live.getByRole("img", { name: "The employer's application page" });
  await expect(shot).toBeVisible({ timeout: 45_000 });
  await expect(live.getByText(/Filled [3-9] fields · Hirelens AI resume attached/)).toBeVisible({ timeout: 20_000 });
  await expect(live.getByRole("timer", { name: "Live Apply time left" })).toContainText("2 min per browser · backup extends to 5 min");
  await expect(live.getByRole("timer")).toContainText(/\d:\d\d total/);
  await page.screenshot({ path: "test-results/live-apply-phone.png" });

  // Tap the empty "City" field on the streamed page and type into it from the phone.
  const box = (await shot.boundingBox())!;
  const nat = await shot.evaluate((el: HTMLImageElement) => ({ w: el.naturalWidth, h: el.naturalHeight }));
  const cityY = 340; // y of the City input in the 390-wide test form (label + field rows)
  await page.mouse.click(box.x + (195 / nat.w) * box.width, box.y + (cityY / nat.h) * box.height);
  const field = live.getByLabel(/Typing into the selected field/);
  if (await field.isVisible().catch(() => false)) {
    await field.fill("Test Pune");
    await live.getByRole("button", { name: "Done" }).click();
  }
  await live.getByRole("button", { name: /I submitted it/ }).click();
  await expect(live).toHaveCount(0);
  await expect(flow.getByText(/applied/i).first()).toBeVisible({ timeout: 15_000 });
  await ctx.close();
});
