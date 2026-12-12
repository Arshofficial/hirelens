import { expect, test, type Page } from "@playwright/test";

function makePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const content = ["BT", "/F1 11 Tf", "14 TL", "50 780 Td", ...lines.map((l) => `(${esc(l)}) Tj T*`), "ET"].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function ask(page: Page, text: string) {
  await page.getByLabel("Message HireLens").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("no session: home sends you to account creation", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\/\?mode=signup/);
});

test("signed in: attach resume → jobs for my resume → match posting → report → tailor → track", async ({ page }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.user@example.com");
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

  await ask(page, "jobs that match my resume");
  await expect(page.getByRole("region", { name: "Closest to your resume" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /View all .*matches/ }).click();
  const matches = page.getByRole("dialog", { name: "Your matches" });
  await matches.getByRole("button", { name: "Suggest resume bullets" }).first().click();
  await expect(matches.getByText(/Grounded in your resume|no evidence/).first()).toBeVisible({ timeout: 30_000 });
  await expect(matches.getByRole("link", { name: /Apply/ }).first()).toHaveAttribute("href", /^https?:\/\//);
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

  // Documents: the saved job and the report are listed; removing the resume clears it from the chat.
  await page.getByRole("button", { name: "Documents" }).first().click();
  const docs = page.getByRole("dialog", { name: "Your documents" });
  await expect(docs.getByRole("region", { name: "Saved jobs" }).getByText(/Full-Stack Developer/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/documents.png" });
  await docs.getByRole("button", { name: "Remove Test Resume - E2E" }).first().click();
  await expect(docs.getByText(/Drop your resume here/)).toBeVisible();
  await docs.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText(/Resume: .* ready/)).toHaveCount(0);
});
