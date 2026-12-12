// Capture README screenshots from a running local stack (dev sign-in, sample job source).
// Usage: start API with AUTH_MODE=dev JOB_SOURCES=sample, serve the web build, then: node e2e/screenshots.mjs
import { chromium } from "@playwright/test";
const out = process.env.OUT ?? "../../docs/screenshots";
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const ask = async (t) => {
  await page.getByLabel("Message HireLens").fill(t);
  await page.getByRole("button", { name: "Send" }).click();
};
await page.goto("http://localhost:3000/login/");
await page.getByLabel("Email").fill("test.screens@example.com");
await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
await page.waitForURL("http://localhost:3000/");
await page.getByText(/live postings/).waitFor();
await page.screenshot({ path: `${out}/home.png` });
await ask("remote react jobs");
await page.getByRole("button", { name: /Job ID/ }).first().waitFor();
await page.screenshot({ path: `${out}/chat.png` });
await page.getByRole("button", { name: /Job ID/ }).first().click();
await page.getByRole("dialog", { name: "Job posting" }).getByRole("region", { name: "Job description" }).waitFor();
await page.screenshot({ path: `${out}/posting.png` });
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "Job pool" }).first().click();
await page.getByText(/matching postings/).waitFor();
await page.screenshot({ path: `${out}/pool.png` });
await browser.close();
