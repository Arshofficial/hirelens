import { expect, test } from "@playwright/test";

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

test("demo mode: report with citations, grounded bullets, chat, tracker", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /try the demo/i }).click();
  await expect(page.getByText(/demo mode/i)).toBeVisible();
  await expect(page.getByRole("cell", { name: /Test Resume – Demo Candidate/ })).toBeVisible();

  await page.getByRole("link", { name: /Test JD – Frontend Engineer/ }).click();
  await expect(page.getByRole("figure", { name: /match score/i })).toBeVisible();
  await expect(page.getByText(/evidence quotes verified/)).toBeVisible();

  await page.getByRole("button", { name: /suggest bullets/i }).click();
  await expect(page.getByLabel("Grounded").first()).toBeVisible();

  await page.getByRole("link", { name: "Chat" }).click();
  await page.getByLabel("Your question").fill("Which cloud have I deployed services to?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("answer")).toContainText(/Azure/);
  await page.getByTestId("answer").getByRole("button", { name: /Source S\d/ }).first().click();
  await expect(page.getByRole("note").first()).toBeVisible();

  await page.getByRole("link", { name: "Tracker" }).click();
  await expect(page.getByRole("cell", { name: /Test Company – Demo Co/ }).first()).toBeVisible();
});

test("signed in: upload resume → add JD → match → tailor → track", async ({ page }) => {
  await page.goto("/login/");
  await page.getByLabel("Email").fill("test.user@example.com");
  await page.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await expect(page.getByRole("heading", { name: "Documents", exact: true })).toBeVisible();

  await page.getByLabel("Title").first().fill("Test Resume – E2E Candidate");
  await page.getByLabel("File").setInputFiles({
    name: "resume.pdf",
    mimeType: "application/pdf",
    buffer: makePdf([
      "Test Resume - E2E Candidate",
      "- Built React and TypeScript dashboards for recruiters.",
      "- Developed Node.js REST APIs with PostgreSQL.",
      "- Deployed services on Azure with GitHub Actions CI.",
    ]),
  });
  await page.getByRole("button", { name: "Upload" }).click();

  await page.getByLabel("Title", { exact: true }).nth(1).fill("Test JD – E2E Frontend Role");
  await page.getByLabel("Job description", { exact: true }).fill(
    "Requirements\n- 3+ years with React and TypeScript\n- Node.js APIs with PostgreSQL\n- CI/CD with GitHub Actions\nNice to have\n- GraphQL",
  );
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page.getByText("Ready")).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole("button", { name: /analyse match/i }).click();
  await expect(page).toHaveURL(/\/report\/\?id=/, { timeout: 30_000 });
  await expect(page.getByRole("figure", { name: /match score/i })).toBeVisible();

  await page.getByRole("button", { name: /suggest bullets/i }).click();
  await expect(page.getByLabel("Grounded").first()).toBeVisible();

  await page.getByLabel("Company").fill("Test Company – E2E");
  await page.getByRole("button", { name: /add to tracker/i }).click();
  await page.getByRole("link", { name: /open tracker/i }).click();
  await page.getByLabel(/Status for Test Company – E2E/).selectOption("applied");
  await page.reload();
  await expect(page.getByLabel(/Status for Test Company – E2E/)).toHaveValue("applied");
});
