import { expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

// GitHub's public API, stood in for: one user with two repositories.
test("Account: fill resume gaps from GitHub, accept one, dismiss one", async ({ page }) => {
  await page.route("https://api.github.com/**", async (route) => {
    const u = route.request().url();
    if (/\/users\/test-dev$/.test(u)) return route.fulfill({ json: { login: "test-dev", name: "Test Dev", bio: null, blog: null, public_repos: 2 } });
    if (/\/users\/test-dev\/repos/.test(u))
      return route.fulfill({
        json: [
          { name: "test-ledger-sync", html_url: "https://github.com/test-dev/test-ledger-sync", description: "Test ledger sync service", language: "Go", stargazers_count: 3, fork: false, pushed_at: "2026-11-01T00:00:00Z" },
          { name: "test-chart-kit", html_url: "https://github.com/test-dev/test-chart-kit", description: "Test chart components", language: "TypeScript", stargazers_count: 1, fork: false, pushed_at: "2026-10-01T00:00:00Z" },
        ],
      });
    if (/\/readme$/.test(u)) return route.fulfill({ body: "# Test readme" });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/login/");
  await page.getByLabel("Email").fill(`test.gaps.${Date.now()}@example.com`);
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.goto("/");
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Gaps.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(["Test Resume - Gaps Candidate", "- Built React dashboards.", "- Developed Node.js REST APIs."]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Account" }).first().click();
  const box = page.getByRole("dialog", { name: "Account" }).getByRole("region", { name: "Fill resume gaps" });
  await box.getByPlaceholder("Your GitHub username").fill("test-dev");
  await box.getByRole("button", { name: "Find gaps" }).click();
  await expect(box.getByText("test-ledger-sync: Test ledger sync service")).toBeVisible({ timeout: 20_000 });
  await box.getByRole("listitem").filter({ hasText: "test-ledger-sync" }).getByRole("button", { name: "Use it" }).click();
  await box.getByRole("listitem").filter({ hasText: "test-chart-kit" }).getByRole("button", { name: "Not relevant" }).click();
  await expect(box.getByText(/Used in your Hirelens AI resumes \(1\)/)).toBeVisible();
  await expect(box.getByText(/Missing from your resume/)).toHaveCount(0);
  await box.getByRole("button", { name: "Disconnect" }).click();
  await expect(box.getByText(/Used in your Hirelens AI resumes/)).toHaveCount(0);
});
