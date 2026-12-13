import { expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

test("Apply with AI: pick Claude → copy hidden prompt → paste link code → tracker → HireLens re-score", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Stand-ins for the AI sites, so the test needs no network.
  await context.route(/https:\/\/(claude\.ai|chatgpt\.com)\/.*/, (r) => r.fulfill({ contentType: "text/html", body: "<title>Test AI chat</title>Test AI chat" }));

  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.apply@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.goto("/");
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Apply AI.pdf",
    mimeType: "application/pdf",
    buffer: makePdf([
      "Test Resume - Apply AI Candidate",
      "- Built React and TypeScript dashboards for recruiters.",
      "- Developed Node.js REST APIs with Express and PostgreSQL.",
      "- Deployed services on Azure with GitHub Actions CI and Docker.",
    ]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("Message HireLens").fill("full-stack node developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Full-Stack Developer.*Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();

  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByRole("button", { name: /Use Claude/ })).toBeVisible();
  await page.screenshot({ path: "test-results/apply-ai-pick.png" });
  // Picking an AI opens nothing by itself.
  const pages = context.pages().length;
  await flow.getByRole("button", { name: /Use Claude/ }).click();
  await expect(flow.getByText(/We recommend the Claude desktop app/)).toBeVisible();
  expect(context.pages().length).toBe(pages);
  await page.screenshot({ path: "test-results/apply-ai-open.png" });
  // Only "Open Claude" opens a tab.
  const [aiTab] = await Promise.all([context.waitForEvent("page"), flow.getByRole("link", { name: /Open Claude/ }).click()]);
  await expect(aiTab).toHaveURL(/claude\.ai\/new/);
  await aiTab.close();
  await flow.getByRole("button", { name: /I'm in a new chat/ }).click();

  // The prompt is never shown on screen; it goes straight to the clipboard.
  await flow.getByRole("button", { name: "Copy prompt" }).click();
  await expect(flow.getByRole("button", { name: /Prompt copied — paste it into Claude/ })).toBeVisible();
  await page.screenshot({ path: "test-results/apply-ai-copied.png" });
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain("SESSION RULES — strict");
  await expect(flow.getByText("SESSION RULES")).toHaveCount(0);
  const code = prompt.match(/HLA-[A-Z0-9]{4}-[A-Z0-9]{4}/)![0];

  // What the user's AI would reply with.
  const box = flow.getByLabel("Link code from Claude");
  await expect(box).toBeVisible({ timeout: 6_000 });
  await box.fill("wrong text");
  await flow.getByRole("button", { name: "Link to my tracker" }).click();
  await expect(flow.getByText(/No HireLens code found/)).toBeVisible();
  await page.screenshot({ path: "test-results/apply-ai-paste.png" });
  await box.fill(`HireLens application link\nCode: ${code}\nJob: HL-XXXXXXX\nFit estimate: 83 (HireLens score before: n/a)`);
  await flow.getByRole("button", { name: "Link to my tracker" }).click();
  await expect(flow.getByText(/In your tracker:/)).toBeVisible();
  await expect(flow.getByText("83")).toBeVisible();

  // HireLens checks the tailored resume itself.
  await flow.getByLabel("Tailored resume").fill(
    [
      "Test Resume - Apply AI Candidate (tailored)",
      "Full-stack developer focused on Node.js and React.",
      "- Developed Node.js REST APIs with Express and PostgreSQL for recruiting tools.",
      "- Built React and TypeScript dashboards for recruiters.",
      "- Deployed services on Azure with GitHub Actions CI and Docker.",
      "Skills: Node.js, Express, PostgreSQL, React, TypeScript, Azure, Docker, GitHub Actions",
    ].join("\n"),
  );
  await flow.getByRole("button", { name: "Score it" }).click();
  await expect(flow.getByRole("button", { name: "View tailored report" })).toBeVisible({ timeout: 45_000 });
  await page.screenshot({ path: "test-results/apply-ai-done.png" });

  await flow.getByRole("button", { name: "Open tracker" }).click();
  const tracker = page.getByRole("dialog", { name: "Application tracker" });
  await expect(tracker.getByText("Applied with Claude")).toBeVisible();
  await expect(tracker.getByRole("combobox").first()).toHaveValue("applied");
  await page.screenshot({ path: "test-results/apply-ai-tracker.png" });
});
