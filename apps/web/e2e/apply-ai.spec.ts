import { expect, test } from "@playwright/test";
import { makePdf } from "./helpers";

test("Apply with AI: Hirelens AI writes the kit; Claude (via the connector) or the user applies; tracker updates", async ({ page, context, request }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.route(/https:\/\/(claude\.ai|chatgpt\.com)\/.*/, (r) => r.fulfill({ contentType: "text/html", body: "<title>Test AI chat</title>Test AI chat" }));

  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.apply@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.goto("/");
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({
    name: "Test Resume - Apply AI.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(["Test Resume - Apply AI Candidate", "- Built React and TypeScript dashboards for recruiters.", "- Developed Node.js REST APIs with Express and PostgreSQL.", "- Deployed services on Azure with GitHub Actions CI and Docker."]),
  });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("Message Hirelens AI").fill("full-stack node developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Full-Stack Developer.*Job ID/ }).first().click();
  const pages = context.pages().length;
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();

  // Hirelens AI prepares everything in the app; nothing opens by itself.
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 30_000 });
  expect(context.pages().length).toBe(pages);
  await expect(flow.getByText("How do you want to apply?")).toBeVisible();
  // On a computer: the Hirelens AI extension first, then Claude, ChatGPT, and Live Apply last.
  const order = await flow.locator("div.rounded-xl p.font-medium").allTextContents();
  const at = (name: string) => order.findIndex((t) => t.startsWith(name));
  expect(at("Hirelens AI extension")).toBe(0);
  expect(at("Apply with Claude")).toBeGreaterThan(0);
  expect(at("Apply with Claude")).toBeLessThan(at("Apply with ChatGPT"));
  expect(at("Apply with ChatGPT")).toBeLessThan(at("Live Apply"));
  // The kit is open on white paper: the resume drawn as it prints, the cover note and the answers.
  const preview = flow.frameLocator('iframe[title="Tailored resume preview"]');
  await expect(preview.locator("h1")).toBeVisible();
  await expect(preview.getByText("Test Resume - Apply AI Candidate").first()).toBeVisible();
  await expect(flow.getByRole("heading", { name: "Cover note" })).toBeVisible();
  // Details forms ask for, typed once: saved, then shown as a summary.
  const details = flow.getByRole("region", { name: "Your details for application forms" });
  await details.getByLabel("City you live in").fill("Test City");
  await details.getByLabel("Notice period").fill("30 days");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(details.getByText("Test City")).toBeVisible();
  await expect(details.getByText("4 of 6 missing", { exact: false })).toBeVisible();
  await page.screenshot({ path: "test-results/apply-ai-kit.png", fullPage: true });

  // One-time connector setup, then hand the job to Claude.
  await flow.getByRole("button", { name: "Connect Claude" }).click();
  const link = (await flow.locator("code").first().textContent())!.trim();
  expect(link).toMatch(/\/mcp\/hlc_/);
  await flow.getByRole("button", { name: "I've added it" }).click();
  await flow.getByRole("button", { name: "Apply with Claude" }).click();
  await expect(flow.getByText(/Added to your Claude queue/)).toBeVisible();
  await expect(flow.getByRole("link", { name: "Open Claude app" })).toHaveAttribute("href", /^claude:\/\/claude.ai\/new\?q=/);
  await page.screenshot({ path: "test-results/apply-ai-claude.png" });

  // What the user's Claude does through the connector: read the queue, mark it applied.
  const call = async (name: string, args: Record<string, string> = {}) =>
    (await (await request.post(link.replace(/^https?:\/\/[^/]+/, "http://localhost:8787"), { data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } })).json()).result.content[0].text as string;
  const queue = await call("list_application_queue");
  const id = queue.match(/application_id: ([0-9a-f-]{36})/)![1]!;
  expect(await call("get_application_kit", { application_id: id })).toContain("TAILORED RESUME");
  expect(await call("mark_applied", { application_id: id })).toContain("Marked as applied");

  await flow.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Tracker" }).first().click();
  const tracker = page.getByRole("dialog", { name: "Application tracker" });
  await expect(tracker.getByText("Applied with Claude")).toBeVisible();
  await expect(tracker.getByRole("combobox").first()).toHaveValue("applied");
  await page.screenshot({ path: "test-results/apply-ai-tracker.png" });
});

test("Apply with AI on an iPhone: apply yourself with copied details → 'Did you apply?' → tracker", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148" });
  const page = await ctx.newPage();
  await ctx.route(/https:\/\/example\.com\/.*|https:\/\/.*\.example\.com\/.*/, (r) => r.fulfill({ contentType: "text/html", body: "Test employer page" }));
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.applyphone@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "Test Resume - Phone.pdf", mimeType: "application/pdf", buffer: makePdf(["Test Resume - Phone", "- Built React apps with Node.js and PostgreSQL."]) });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("react developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 30_000 });
  // On an iPhone: "Apply yourself" with copied details for the Fill with Hirelens AI bookmark; no Live Apply, no ChatGPT/Claude.
  const titles = await flow.locator("div.rounded-xl p.font-medium").allTextContents();
  expect(titles.some((t) => t.startsWith("Apply yourself"))).toBe(true);
  expect(titles.some((t) => /Live Apply|Apply with (ChatGPT|Claude)/.test(t))).toBe(false);
  await expect(flow.getByRole("link", { name: /Set up the “Fill with Hirelens AI” bookmark/ })).toHaveAttribute("href", "/fill/");
  await page.screenshot({ path: "test-results/apply-ai-phone.png", fullPage: true });
  const [tab] = await Promise.all([ctx.waitForEvent("page"), flow.getByRole("link", { name: /Open the job/ }).click()]);
  await tab.close();
  await flow.getByRole("button", { name: "Yes, add to tracker" }).click();
  await expect(flow.getByText(/In your tracker as applied/)).toBeVisible();
  const overflow = await page.evaluate(() => {
    const d = document.querySelector("dialog[open]")!.getBoundingClientRect().right + 1;
    return [...document.querySelectorAll("dialog[open] *")].filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > d).length;
  });
  expect(overflow).toBe(0);
  await ctx.close();
});

test("Apply with ChatGPT (Plus/Pro): connect once, queue, ChatGPT marks it applied, tracker says ChatGPT", async ({ page, context, request }) => {
  await context.route(/https:\/\/(claude\.ai|chatgpt\.com)\/.*/, (r) => r.fulfill({ contentType: "text/html", body: "<title>Test AI chat</title>Test AI chat" }));
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.applygpt@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "Test Resume - GPT.pdf", mimeType: "application/pdf", buffer: makePdf(["Test Resume - GPT Candidate", "- Developed Node.js REST APIs with Express and PostgreSQL."]) });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("node developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 30_000 });

  // Without the connector: copy & paste stays the default, with an offer to connect.
  // Same flow as Claude: connect first; copy & paste stays as a small fallback link on both.
  await expect(flow.getByRole("button", { name: "Connect ChatGPT" })).toBeVisible();
  await expect(flow.getByRole("button", { name: "Copy & paste instead" })).toHaveCount(2);
  // Recommendation changed to ChatGPT, with the Plus price in the viewer's currency (tests run in India time).
  await expect(flow.getByText("Recommended", { exact: true })).toBeVisible();
  await expect(flow.getByText(/ChatGPT Plus \(₹1,999 a month, billed by OpenAI\).*If you already have Plus or Pro, you can connect it right away/)).toBeVisible();
  // "How it works" pop-up: why, how to get Plus, come back, connect, docs.
  await flow.getByRole("button", { name: "How it works" }).click();
  const guide = flow.getByRole("dialog", { name: "Using Hirelens AI with ChatGPT" });
  await expect(guide.getByText(/Get ChatGPT Plus at/)).toBeVisible();
  await expect(guide.getByRole("link", { name: /Full guide in the docs/ })).toHaveAttribute("href", "/docs/#8-the-hirelens-connector-mcp");
  await page.screenshot({ path: "test-results/apply-ai-plus-guide.png" });
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await flow.getByRole("button", { name: "Connect ChatGPT" }).click();
  await expect(flow.getByText(/chatgpt\.com\/plugins/)).toBeVisible();
  const link = (await flow.locator("code").first().textContent())!.trim();
  await flow.getByRole("button", { name: "I've added it" }).click();
  await flow.getByRole("button", { name: "Apply with ChatGPT" }).click();
  await expect(flow.getByText(/Added to your ChatGPT queue/)).toBeVisible();
  await expect(flow.getByRole("link", { name: /Open ChatGPT/ })).toHaveAttribute("href", /^https:\/\/chatgpt\.com\/\?q=/);
  await page.screenshot({ path: "test-results/apply-ai-chatgpt.png" });

  // What ChatGPT does through its own link.
  const call = async (name: string, args: Record<string, string> = {}) =>
    (await (await request.post(link.replace(/^https?:\/\/[^/]+/, "http://localhost:8787"), { data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } })).json()).result.content[0].text as string;
  const id = (await call("list_application_queue")).match(/application_id: ([0-9a-f-]{36})/)![1]!;
  expect(await call("mark_applied", { application_id: id })).toContain("Marked as applied");

  await flow.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Tracker" }).first().click();
  await expect(page.getByRole("dialog", { name: "Application tracker" }).getByText("Applied with ChatGPT")).toBeVisible();

  // Account shows both connectors separately.
  await page.getByRole("dialog", { name: "Application tracker" }).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Account" }).first().click();
  const account = page.getByRole("dialog", { name: "Account" });
  await expect(account.getByRole("region", { name: "ChatGPT connector" }).getByText("Connected")).toBeVisible();
  await expect(account.getByRole("region", { name: "Claude connector" }).getByRole("button", { name: "Connect Claude" })).toBeVisible();
});

test("Apply with AI: a failed step pauses with finished steps kept; Try again continues from there", async ({ page, context }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.applysteps@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.waitForURL(/localhost:3000\/$/);
  await page.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "Test Resume - Steps.pdf", mimeType: "application/pdf", buffer: makePdf(["Test Resume - Steps Candidate", "- Developed Node.js REST APIs with Express and PostgreSQL."]) });
  await expect(page.getByText(/Resume: .* ready/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message Hirelens AI").fill("node developer jobs");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Job ID/ }).first().click();

  // The second step (cover note) fails once, like a provider outage.
  let calls = 0;
  await context.route("http://localhost:8787/v1/apply-ai/kit", async (r) => {
    calls++;
    if (calls === 2) return r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UPSTREAM", message: "Test: AI provider unavailable", requestId: "test" } }) });
    return r.continue();
  });
  await page.getByRole("dialog", { name: "Job posting" }).getByRole("button", { name: "Apply with AI" }).click();
  const flow = page.getByRole("dialog", { name: "Apply with AI" });
  await expect(flow.getByText("Paused")).toBeVisible({ timeout: 30_000 });
  const steps = flow.getByRole("list", { name: "Steps" });
  await expect(steps.getByRole("listitem").filter({ hasText: "Tailoring your resume" }).getByLabel("Done")).toBeVisible();
  await expect(steps.getByRole("listitem").filter({ hasText: "Writing your cover note" }).getByLabel("Stopped here")).toBeVisible();
  await expect(flow.getByText(/Finished steps are saved/)).toBeVisible();
  await page.screenshot({ path: "test-results/apply-ai-paused.png" });

  await flow.getByRole("button", { name: /retry/i }).click();
  await expect(flow.getByText("Your application is ready")).toBeVisible({ timeout: 30_000 });
  // Resumed: one call for the note, one to finish. The resume step wasn't sent again.
  expect(calls).toBe(4);
});
