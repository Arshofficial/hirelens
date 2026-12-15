import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

// The Hirelens AI extension, loaded into a real Chrome: connect it from /extension/, then fill an employer form with one click.
test("browser extension: connect from Hirelens AI, fill the employer form with resume attached, mark applied", async () => {
  test.setTimeout(150_000);
  const ext = join(process.cwd(), "../extension/dist-test");
  execSync("node build.mjs --test", { cwd: join(process.cwd(), "../extension") });
  const id = readFileSync(join(ext, "id.txt"), "utf8").trim();
  const ctx = await chromium.launchPersistentContext("", {
    headless: true,
    // Extensions need a full browser: the default headless shell can't load them.
    channel: process.env.PW_CHANNEL || "chromium",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    viewport: { width: 1280, height: 800 },
  });
  const page = await ctx.newPage();
  await page.goto("http://localhost:3000/login/");
  await page.getByLabel("Email").fill(`test.extension.${Date.now()}@example.com`);
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Extension.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(["Test Extensioncandidate", "test.extension@example.com | +91 90000 33333", "- Built React apps with Node.js and PostgreSQL."]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 45_000 });
  await expect(flow.getByText("Hirelens AI extension (Chrome, Edge)")).toBeVisible();
  await expect(flow.getByText("Installed · Recommended")).toBeVisible();
  // "Open the job" tells the extension which job this is, so it's picked even on a different site.
  const [jobTab] = await Promise.all([ctx.waitForEvent("page"), flow.getByRole("link", { name: /Open the job/ }).click()]);
  await jobTab.close();

  // Connect this browser on /extension/.
  await page.goto("http://localhost:3000/extension/");
  await expect(page.getByText("The extension is installed in this browser.")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Connect this browser" }).click();
  await expect(page.getByRole("button", { name: "Connected" })).toBeVisible();

  // An employer form in one tab, the popup in another (pointed at the form's tab).
  const form = await ctx.newPage();
  await form.goto("http://localhost:3000/e2e-test-form.html");
  const helper = await ctx.newPage();
  await helper.goto(`chrome-extension://${id}/popup.html`);
  const formTabId = await helper.evaluate(async () => (await chrome.tabs.query({ url: "http://localhost:3000/e2e-test-form.html" }))[0]!.id!);
  await helper.goto(`chrome-extension://${id}/popup.html?tab=${formTabId}`);
  await expect(helper.getByLabel("Application")).toBeVisible({ timeout: 15_000 });
  await expect(helper.getByText("The job you opened from Hirelens AI.")).toBeVisible();
  await helper.getByRole("button", { name: "Fill this page" }).click();
  await expect(helper.getByText(/Filled \d+ fields? · resume attached/)).toBeVisible({ timeout: 60_000 });
  await expect(form.locator("#fn")).toHaveValue("Test");
  await expect(form.locator("#em")).toHaveValue("test.extension@example.com");
  expect(await form.locator("#cv").evaluate((el: HTMLInputElement) => el.files?.[0]?.type)).toBe("application/pdf");
  await expect(form.getByRole("heading", { name: /Test Live Role/ })).toBeVisible(); // never submitted
  // An Ashby-style form: a plain "Name" field is filled; location and LinkedIn (not in this resume) are left for the user.
  await form.goto("http://localhost:3000/e2e-ashby-form.html");
  await helper.goto(`chrome-extension://${id}/popup.html?tab=${formTabId}`);
  await helper.getByRole("button", { name: "Fill this page" }).click();
  await expect(helper.locator("#status")).toContainText(/Filled \d+ fields? · resume attached/, { timeout: 60_000 });
  await expect(form.locator("#_systemfield_name")).toHaveValue("Test Extensioncandidate");
  await expect(form.locator("#_systemfield_email")).toHaveValue("test.extension@example.com");
  // A SmartRecruiters-style form: every field inside web components (shadow DOM), resume into a drop zone.
  await form.goto("http://localhost:3000/e2e-components-form.html");
  await helper.goto(`chrome-extension://${id}/popup.html?tab=${formTabId}`);
  await helper.getByRole("button", { name: "Fill this page" }).click();
  await expect(helper.locator("#status")).toContainText(/Filled \d+ fields? · resume attached/, { timeout: 60_000 });
  const value = (id: string) => form.locator(`#${id}`).evaluate((el) => (el as unknown as { value: string }).value);
  expect(await value("first-name-input")).toBe("Test");
  expect(await value("email-input")).toBe("test.extension@example.com");
  expect(await value("confirm-email-input")).toBe("test.extension@example.com");
  expect((await value("hiring-manager-message-input")).length).toBeGreaterThan(20);
  expect(await form.locator("#resume-drop").evaluate((el) => (el as unknown as { files: FileList }).files.length)).toBe(1);
  // Couldn't apply: kept in the tracker with the reason.
  await helper.getByRole("button", { name: "Couldn't apply" }).click();
  await helper.getByLabel("What went wrong?").selectOption("The form had errors");
  await helper.getByRole("button", { name: "Save to tracker" }).click();
  await expect(helper.getByText("Saved as “Couldn't apply” in your tracker.")).toBeVisible();
  await helper.getByRole("button", { name: "I submitted it" }).click();
  await expect(helper.getByText("Marked as applied in your Hirelens AI tracker.")).toBeVisible();
  await ctx.close();
});
