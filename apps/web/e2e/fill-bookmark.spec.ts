import { expect, test } from "@playwright/test";

// The "Fill with Hirelens AI" bookmark: fills a form from HireLens-marked clipboard JSON, skips password fields, never submits.
test("Fill with Hirelens AI bookmark fills the employer form from copied details", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/fill/");
  await page.getByRole("button", { name: "Copy bookmark code" }).click();
  const code = await page.evaluate(() => navigator.clipboard.readText());
  expect(code.startsWith("javascript:")).toBe(true);

  await page.goto("/e2e-test-form.html");
  const data = {
    hirelens: 1,
    fields: { firstName: "Test", lastName: "Bookmark", email: "test.bookmark@example.com" },
    coverNote: "Test cover note from Hirelens AI.",
    answers: [],
  };
  await page.evaluate((d) => navigator.clipboard.writeText(JSON.stringify(d)), data);
  let message = "";
  page.on("dialog", (d) => ((message = d.message()), void d.accept()));
  await page.evaluate((src) => new Function(decodeURIComponent(src.slice("javascript:".length)))(), code);
  await expect(page.locator("#fn")).toHaveValue("Test");
  await expect(page.locator("#ln")).toHaveValue("Bookmark");
  await expect(page.locator("#em")).toHaveValue("test.bookmark@example.com");
  await expect(page.locator("#cl")).toHaveValue("Test cover note from Hirelens AI.");
  await expect.poll(() => message).toMatch(/filled 4 fields/);
  await expect(page.getByRole("heading", { name: /Test Live Role/ })).toBeVisible(); // not submitted
});
