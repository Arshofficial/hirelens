import { expect, test, type Page } from "@playwright/test";
import { makePdf } from "./helpers";

// Matching is hidden in the UI for now; these flows still cover it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("hirelens.jobActions", "all"));
});

// Every main screen at phone, tablet and desktop widths: nothing may overflow sideways.
// Screenshots land in test-results/responsive/ for a visual check.
const SIZES = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

async function noSideScroll(page: Page, label: string) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `${label}: page is wider than the screen`).toBeLessThanOrEqual(inner);
  // Inside an open pop-up, nothing may stick out past its right edge (the pop-up clips it, so the page check misses it).
  const sticking = await page.evaluate(() => {
    const d = document.querySelector("dialog[open]");
    if (!d) return [];
    const edge = d.getBoundingClientRect().right + 1;
    return [...d.querySelectorAll("*")]
      .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > edge)
      .slice(0, 3)
      .map((el) => `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`);
  });
  expect(sticking, `${label}: content wider than the pop-up`).toEqual([]);
}

for (const size of SIZES) {
  test(`responsive layout · ${size.name} (${size.width}px)`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const shot = async (n: string) => {
      await noSideScroll(page, `${size.name}/${n}`);
      await page.screenshot({ path: `test-results/responsive/${size.name}-${n}.png` });
    };
    const openNav = async (label: string) => {
      if (size.width < 768) await page.getByRole("button", { name: "Open menu" }).click();
      await page.getByRole("button", { name: label, exact: true }).first().click();
    };

    await page.goto("/login/");
    await shot("login");
    await page.getByLabel("Email").fill(`test.${size.name}.${Date.now()}@example.com`); // fresh user each try: a retry must start without a resume
    await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
    await page.waitForURL(/localhost:3000\/$/);
    await expect(page.getByText("Start with your resume")).toBeVisible({ timeout: 20_000 }); // CI machines are slower
    await page.waitForTimeout(600);
    await shot("home");

    await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
      name: `Test Resume - ${size.name}.pdf`,
      mimeType: "application/pdf",
      buffer: makePdf(["Test Resume", "- Built React and TypeScript dashboards.", "- Node.js APIs with PostgreSQL on Azure; Docker; Kubernetes."]),
    });
    await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });

    await page.getByLabel("Message Hirelens AI").fill("platform engineer jobs");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: /Job ID/ }).first()).toBeVisible();
    await page.waitForTimeout(500);
    await shot("chat");

    if (size.width < 768) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await page.waitForTimeout(300);
      await shot("menu");
      await page.getByRole("button", { name: /^Close sidebar \(/ }).click();
      await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeHidden();
    }

    await page.getByRole("button", { name: /Job ID/ }).first().click();
    const posting = page.getByRole("dialog", { name: "Job posting" });
    await expect(posting.getByRole("region", { name: "Job description" })).toBeVisible();
    await shot("posting");
    await posting.getByRole("button", { name: "Apply with AI" }).click();
    await expect(page.getByRole("dialog", { name: "Apply with AI" }).getByText(/We open the employer's form here/)).toBeVisible({ timeout: 30_000 });
    await shot("apply-ai");
    await page.getByRole("button", { name: "Back to Job posting" }).click();
    await posting.getByRole("button", { name: /match with my resume/i }).click();
    const report = page.getByRole("dialog", { name: "Match report" });
    await expect(report.getByRole("figure", { name: /match score/i })).toBeVisible({ timeout: 30_000 });
    await shot("report");
    await report.getByRole("button", { name: "Close" }).click();

    // Jobs is a tab next to Chat now (no pop-up): every posting is reachable by scrolling.
    await page.getByRole("tab", { name: "Jobs" }).click();
    const jobs = page.getByRole("tabpanel", { name: "Jobs" });
    await jobs.getByText(/showing \d+/).waitFor();
    await page.waitForTimeout(500);
    await shot("jobs");
    for (let i = 0; i < 30 && !(await jobs.getByText(/reached the end/).isVisible()); i++) {
      await jobs.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await page.waitForTimeout(400);
    }
    await expect(jobs.getByText(/reached the end · all \d+ postings shown/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("tab", { name: "Chat" }).click();
    await expect(page.getByRole("tabpanel", { name: "Chat" })).toBeVisible();

    for (const [label, dialog] of [
      ["Documents", "Your documents"],
      ["Tracker", "Application tracker"],
      ["Metrics", "LLM ops metrics"],
      ["Invite & earn", "Invite & earn"],
      ["Account", "Account"],
      ["Docs & legal", "Docs & legal"],
    ] as const) {
      await openNav(label);
      const d = page.getByRole("dialog", { name: dialog });
      await expect(d).toBeVisible();
      await page.waitForTimeout(700);
      await shot(label.toLowerCase().replace(/\s+/g, "-"));
      // The pop-up's frame keeps a soft animation running, so "stable" can take a while on slow CI machines.
    await d.getByRole("button", { name: "Close" }).click({ force: true });
      // Pop-ups fade out before they close.
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
  });
}
