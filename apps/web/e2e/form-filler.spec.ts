import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The shared form filler (extension + Android app) against stand-ins for the applicant systems behind Hirelens AI
// listings: Greenhouse, Lever and SmartRecruiters, modelled on their live forms. No backend needed.
const FILLER = readFileSync(join(process.cwd(), "../mobile/android/app/src/main/assets/hirelens-fill.js"), "utf8");
const PDF = Buffer.from("%PDF-1.4\n% Test resume\n").toString("base64");
const DATA = {
  fields: {
    fullName: "Test Candidate", firstName: "Test", lastName: "Candidate", email: "test.candidate@example.com", phone: "+91 90000 11111",
    linkedin: "https://linkedin.com/in/test-candidate", github: "https://github.com/test-candidate", currentCompany: "Test Labs Pvt Ltd",
    city: "Noida", noticePeriod: "30 days", currentPay: "9.9 LPA", expectedPay: "20 LPA", experience: "4+ years", workAuthorization: "Remote only, no relocation",
  },
  coverNote: "Dear Test team; I build React apps. I would love to help.",
  answers: [{ question: "Describe a product you built with React and what you learned", answer: "Test answer: a React tracker for hiring teams. ".repeat(10) }],
  resume: { name: "Test Resume.pdf", mimeType: "application/pdf", base64: PDF },
};
async function fill(page: Page, path: string) {
  await page.goto(path);
  await page.addScriptTag({ content: FILLER });
  return JSON.parse(await page.evaluate((d) => (window as unknown as { __hirelensFillAsync: (d: unknown) => Promise<string> }).__hirelensFillAsync(d), DATA));
}

test("Greenhouse-style: names, pick lists, 255-char answers; EEO and consent left alone", async ({ page }) => {
  const r = await fill(page, "/e2e-greenhouse-form.html");
  expect(r.ats).toBe("Greenhouse");
  await expect(page.locator("#first_name")).toHaveValue("Test");
  await expect(page.locator("#email")).toHaveValue("test.candidate@example.com");
  await expect(page.locator("#country")).toHaveValue("India"); // from the +91 phone
  await expect(page.locator("#candidate-location")).toHaveValue("Noida, Uttar Pradesh, India");
  await expect(page.locator("#question_1")).toHaveValue("https://linkedin.com/in/test-candidate");
  const long = await page.locator("#question_2").inputValue();
  expect(long.length).toBeGreaterThan(50);
  expect(long.length).toBeLessThanOrEqual(255);
  await expect(page.locator("#question_5")).toHaveValue("Job board");
  await expect(page.locator("#gender")).toHaveValue(""); // equal-opportunity: never answered for the person
  await expect(page.locator("#consent")).not.toBeChecked(); // consent: never ticked
  expect(await page.locator("#resume").evaluate((el: HTMLInputElement) => el.files?.length)).toBe(1);
  expect(r.sensitive).toBeGreaterThanOrEqual(1);
  expect(r.consent).toBe(1);
  expect(r.leftLabels.join("|")).toMatch(/sponsorship/i); // not in the person's details: left, outlined
  await expect(page.getByRole("heading", { name: "Test Greenhouse Role" })).toBeVisible(); // never submitted
});

test("Lever-style: links, current company, numbers-only fields, Yes/No from details; gender left alone", async ({ page }) => {
  const r = await fill(page, "/e2e-lever-form.html");
  expect(r.ats).toBe("");
  const v = (n: string) => page.locator(`[name="${n}"]`).inputValue();
  expect(await v("name")).toBe("Test Candidate");
  expect(await v("org")).toBe("Test Labs Pvt Ltd");
  expect(await v("location")).toBe("Noida");
  expect(await v("urls[LinkedIn]")).toBe("https://linkedin.com/in/test-candidate");
  expect(await v("urls[GitHub]")).toBe("https://github.com/test-candidate");
  expect(await v("cards[a][field1]")).toBe("4");
  expect(await v("cards[a][field4]")).toBe("990000");
  expect(await v("cards[a][field5]")).toBe("2000000");
  expect(await v("cards[a][field6]")).toBe("30");
  await expect(page.locator('[name="cards[a][field2]"][value="No"]')).toBeChecked(); // "no relocation"
  await expect(page.locator('[name="cards[a][field0]"]:checked')).toHaveCount(0);
  await expect(page.locator('[name="cards[a][field7]"]')).toHaveValue("Other job boards");
  expect(await page.locator('[name="resume"]').evaluate((el: HTMLInputElement) => el.files?.length)).toBe(1);
  expect(r.sensitive).toBe(1);
});

test("SmartRecruiters-style: shadow DOM, wiped fields set again, city pick, no ';', national phone", async ({ page }) => {
  const r = await fill(page, "/e2e-smartrecruiters-form.html");
  const value = (id: string) => page.locator(`#${id}`).evaluate((el) => (el as unknown as { value: string }).value);
  expect(r.ats).toBe("");
  expect(await value("first-name-input")).toBe("Test");
  expect(await value("confirm-email-input")).toBe("test.candidate@example.com");
  expect(await value("linkedin-input")).toBe("https://linkedin.com/in/test-candidate");
  expect(await value("city-input")).toBe("Noida, Uttar Pradesh, India");
  expect(await value("phone-input")).toBe("90000 11111");
  const msg = await value("hiring-manager-message-input");
  expect(msg).toContain("Dear Test team, I build React apps.");
  expect(msg).not.toContain(";");
  expect(await page.locator("#resume-drop").evaluate((el) => (el as unknown as { files: FileList }).files.length)).toBe(1);
  expect(await page.locator('input[aria-label="Upload profile image"]').evaluate((el: HTMLInputElement) => el.files?.length)).toBe(0);
  expect(r.left).toBe(0);
});

test("Comeet-style: plain form, phone with code, resume, cover note into the personal note", async ({ page }) => {
  const r = await fill(page, "/e2e-comeet-form.html");
  await expect(page.locator("#firstName")).toHaveValue("Test");
  await expect(page.locator("#phone")).toHaveValue("+91 90000 11111");
  await expect(page.locator("#comment")).toHaveValue(/I build React apps/);
  expect(await page.locator("#cv").evaluate((el: HTMLInputElement) => el.files?.length)).toBe(1);
  expect(r.left).toBe(0);
});

test("A form framed from another site is reported, so the extension can ask for access to it", async ({ page }) => {
  await page.goto("/e2e-test-form.html");
  await page.setContent(`<h1>Test Careers</h1><iframe src="http://127.0.0.1:3000/e2e-comeet-form.html" width="600" height="700"></iframe>`);
  await page.addScriptTag({ content: FILLER });
  const d = JSON.parse(await page.evaluate(() => (window as unknown as { __hirelensDetect: () => string }).__hirelensDetect()));
  expect(d.frames).toEqual([{ origin: "http://127.0.0.1:3000", url: "http://127.0.0.1:3000/e2e-comeet-form.html" }]);
});

test("Multi-step forms: with watch on, the next step fills as it appears", async ({ page }) => {
  await page.goto("/e2e-smartrecruiters-form.html");
  await page.addScriptTag({ content: FILLER });
  await page.evaluate((d) => (window as unknown as { __hirelensFillAsync: (d: unknown) => Promise<string> }).__hirelensFillAsync({ ...d, watch: true }), DATA);
  await page.locator("#next").click();
  await expect(page.locator("#np")).toHaveValue("30 days", { timeout: 5000 });
  await expect(page.locator("#ex")).toHaveValue("4");
});
