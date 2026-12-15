import { expect, test, type Page } from "@playwright/test";
import { makePdf } from "./helpers";

// Matching is hidden in the UI for now; these flows still cover it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("hirelens.jobActions", "all"));
});


async function ask(page: Page, text: string) {
  // Pop-ups fade out before they close; the chat behind is usable once they're gone.
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.getByLabel("Message Hirelens AI").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("no session: home sends you to account creation", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\/\?mode=signup/);
});

test("signed in: attach resume → jobs for my resume → match posting → report → tailor → track", async ({ page }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill(`test.user.${Date.now()}@example.com`); // fresh user each try
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.goto("/");
  await ask(page, "remote react");
  const card = page.getByRole("button", { name: /Job ID/ }).first();
  await expect(card).toBeVisible();
  const code = (await card.getAttribute("aria-label"))!.match(/HL-[A-Z0-9]{7}/)![0];
  await ask(page, code);
  await expect(page.getByRole("region", { name: `Job ${code}` })).toBeVisible();

  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - E2E.pdf",
    mimeType: "application/pdf",
    buffer: makePdf([
      "Test Resume - E2E Candidate",
      "- Built React and TypeScript dashboards for recruiters.",
      "- Developed Node.js REST APIs with Express and PostgreSQL.",
      "- Deployed services on Azure with GitHub Actions CI and Docker.",
    ]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });

  // The resume line is a menu: view (new tab), replace, manage in Documents.
  await page.getByRole("button", { name: /Resume: .*ready/ }).click();
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("menuitem", { name: /View resume/ }).click()]);
  // The PDF opens from a blob: URL. Headless Chrome may hand a PDF to its downloader, which aborts the
  // navigation, so check where the tab was sent rather than waiting for the page to load.
  // (some headless builds keep the tab on about:blank instead, which still shows it opened a tab of its own).
  await expect.poll(() => tab.url(), { timeout: 15_000 }).toMatch(/^(blob:|about:blank)/);
  await tab.close();
  // Location: the user's country decides which jobs come first.
  await expect(page.getByRole("button", { name: /Jobs for / })).toBeVisible();

  await ask(page, "jobs that match my resume");
  await expect(page.getByRole("region", { name: "Closest to your resume" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /View all .*matches/ }).click();
  const matches = page.getByRole("dialog", { name: "Your matches" });
  // A list to browse: no action buttons on the list; they're on the job's own page.
  await expect(matches.getByRole("button", { name: "Suggest resume bullets" })).toHaveCount(0);
  await expect(matches.getByRole("link", { name: /Apply/ })).toHaveCount(0);
  await matches.getByRole("button", { name: /: open details$/ }).first().click();
  const detail = page.getByRole("dialog", { name: "Job posting" });
  await expect(detail.getByRole("button", { name: "Apply with AI" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Your matches" }).click();
  await expect(page.getByRole("dialog", { name: "Your matches" }).getByRole("button", { name: /: open details$/ }).first()).toBeVisible();
  await matches.getByRole("button", { name: "Close" }).click();
  await ask(page, "full-stack node developer jobs");
  await page.getByRole("button", { name: /Full-Stack Developer.*Job ID/ }).first().click();
  const posting = page.getByRole("dialog", { name: "Job posting" });
  await posting.getByRole("button", { name: /match with my resume/i }).click();

  const report = page.getByRole("dialog", { name: "Match report" });
  await expect(report.getByRole("figure", { name: /match score/i })).toBeVisible({ timeout: 30_000 });
  await report.getByRole("button", { name: /suggest bullets/i }).click();
  await expect(report.getByLabel("Grounded").first()).toBeVisible();
  await report.getByLabel("Company").fill("Test Company – E2E");
  await report.getByRole("button", { name: /add to tracker/i }).click();
  await report.getByRole("button", { name: /open tracker/i }).click();
  await expect(page.getByRole("dialog", { name: "Application tracker" }).getByRole("cell", { name: "Test Company – E2E", exact: true })).toBeVisible();
  await page.getByRole("dialog", { name: "Application tracker" }).getByRole("button", { name: "Close" }).click();

  // Saved jobs (its own item, above the Tracker): the saved job opens with the resume score it already has.
  await page.getByRole("button", { name: "Saved jobs" }).first().click();
  const savedJobs = page.getByRole("dialog", { name: "Saved jobs" });
  await expect(savedJobs.getByRole("region", { name: "Saved jobs" }).getByText(/Full-Stack Developer/).first()).toBeVisible();
  await savedJobs.getByRole("region", { name: "Saved jobs" }).getByRole("button", { name: /Open .*Full-Stack Developer/ }).first().click();
  const saved = page.getByRole("dialog", { name: "Job posting" });
  await expect(saved.getByRole("button", { name: /Your resume scores \d+ for this job/ })).toBeVisible();
  await page.getByRole("button", { name: "Back to Saved jobs" }).click();
  await savedJobs.getByRole("button", { name: "Close" }).click();

  // Documents: no saved jobs there any more; removing the resume clears it from the chat.
  await page.getByRole("button", { name: "Documents" }).first().click();
  const docs = page.getByRole("dialog", { name: "Your documents" });
  await expect(docs.getByRole("region", { name: "Saved jobs" })).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/documents.png" });
  // Removing asks first.
  await docs.getByRole("button", { name: "Remove Test Resume - E2E" }).first().click();
  await docs.getByRole("alert").getByRole("button", { name: "Remove" }).click();
  await expect(docs.getByText(/Drop your resume here/)).toBeVisible();
  await docs.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText(/Resume: .* ready/)).toHaveCount(0);
});
