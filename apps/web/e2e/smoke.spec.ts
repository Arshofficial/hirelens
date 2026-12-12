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

test("demo: search the pool by keywords and Job ID, open a posting, ask about the resume", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /which job are we chasing/i })).toBeVisible();
  await page.getByRole("button", { name: "React developer jobs in Bengaluru" }).click();
  await page.getByRole("button", { name: "Try the demo" }).click();
  await ask(page, "React developer jobs in Bengaluru");
  const card = page.getByRole("button", { name: /Senior React Engineer.*Job ID/ }).first();
  await expect(card).toBeVisible();
  const code = (await card.getAttribute("aria-label"))!.match(/HL-[A-Z0-9]{7}/)![0];

  await ask(page, code);
  await expect(page.getByRole("region", { name: `Job ${code}` })).toBeVisible();
  await page.getByRole("region", { name: `Job ${code}` }).getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Job posting" });
  await expect(dialog.getByText(code)).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Job description" })).toContainText("Requirements");
  await dialog.getByRole("button", { name: "Close" }).click();

  await ask(page, "Which cloud have I deployed services to?");
  await expect(page.getByTestId("answer").last()).toContainText(/Azure/);
  await page.getByRole("button", { name: "Tracker" }).click();
  await expect(page.getByRole("dialog", { name: "Application tracker" }).getByRole("cell", { name: /Test Company – Demo Co/ }).first()).toBeVisible();
});

test("signed in: attach resume → jobs for my resume → match posting → report → tailor → track", async ({ page }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.user@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await page.goto("/");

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
});
