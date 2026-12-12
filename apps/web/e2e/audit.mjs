// Flow audit: walks every user path, logs page errors, console errors and failed checks.
import { chromium } from "@playwright/test";
const B = "http://localhost:3000";
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const problems = [];
const ok = (m) => console.log("ok  ", m);
const bad = (m) => { problems.push(m); console.log("FAIL", m); };
let cur = null;
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { bad(`${name}: ${e.message.split("\n").slice(0, 3).join(" | ")}`); if (cur) await cur.screenshot({ path: `/tmp/fail-${name.slice(0, 20).replace(/\W+/g, "_")}.png` }).catch(() => {}); } }
function watch(page, tag) {
  page.on("pageerror", (e) => bad(`[${tag}] pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|415/.test(m.text())) bad(`[${tag}] console: ${m.text().slice(0, 160)}`); });
}
const pdf = (lines) => {
  const content = ["BT", "/F1 11 Tf", "14 TL", "50 780 Td", ...lines.map((l) => `(${l}) Tj T*`), "ET"].join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>", `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n"; const off = [];
  objs.forEach((o, i) => { off.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
};
const ask = async (p, t) => { await p.getByLabel("Message HireLens").fill(t); await p.getByRole("button", { name: "Send" }).click(); };

// ---------- guest → demo ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage(); cur = p; watch(p, "guest/demo");
  await p.goto(B);
  await check("guest typing a message opens sign-in, demo choice sends it", async () => {
    await ask(p, "remote data engineer");
    await p.getByRole("dialog", { name: "Get started" }).getByRole("button", { name: "Try the demo" }).click();
    await p.getByRole("region", { name: /Results for/ }).waitFor({ timeout: 8000 });
  });
  await check("refresh keeps the conversation", async () => {
    await p.reload();
    await p.getByRole("region", { name: /Results for/ }).waitFor({ timeout: 8000 });
  });
  await check("demo: jobs that match my resume uses the demo resume", async () => {
    await ask(p, "jobs that match my resume");
    await p.getByRole("region", { name: "Closest to your resume" }).waitFor({ timeout: 8000 });
  });
  await check("demo: posting modal asks to sign in instead of erroring", async () => {
    await p.getByRole("button", { name: /Job ID/ }).first().click();
    await p.getByRole("button", { name: "Sign in to match your resume" }).click();
    await p.getByRole("dialog", { name: "Get started" }).getByText(/read-only demo/).waitFor();
    await p.keyboard.press("Escape");
  });
  for (const [btn, dlg, sel] of [["Job pool", "Job pool", /matching postings/], ["Documents", "Your documents", /Test Resume/], ["Tracker", "Application tracker", /Test Company/], ["Metrics", "LLM ops metrics", /LLM calls|No LLM calls/]]) {
    await check(`demo: ${btn} modal renders`, async () => {
      await p.getByRole("button", { name: btn, exact: true }).first().click();
      await p.getByRole("dialog", { name: dlg }).getByText(sel).first().waitFor({ timeout: 8000 });
      await p.keyboard.press("Escape");
    });
  }
  await check("demo: report opens from documents modal and back to tracker", async () => {
    await p.getByRole("button", { name: "Documents", exact: true }).first().click();
    await p.getByRole("dialog").getByRole("button", { name: /Test JD – Frontend/ }).click();
    await p.getByRole("dialog", { name: "Match report" }).getByRole("figure").waitFor();
    await p.keyboard.press("Escape");
  });
  await check("demo: attach (+) explains sign-in", async () => {
    await p.getByRole("button", { name: "Attach resume", exact: true }).first().click();
    await p.getByRole("dialog", { name: "Get started" }).waitFor();
  });
  await check("demo: exit demo returns to guest", async () => {
    await p.getByRole("button", { name: "Exit demo" }).click();
    await p.getByRole("heading", { name: /which job/i }).waitFor();
  });
  await check("sidebar: toggle via shortcut, recents list and reopen a chat", async () => {
    await p.goto(`${B}/?demo=1`);
    await p.getByRole("button", { name: /Open sidebar|Close sidebar/ }).first().waitFor();
    const before = await p.getByRole("complementary", { name: "Sidebar" }).boundingBox();
    await p.keyboard.press(process.platform === "darwin" ? "Shift+Meta+S" : "Shift+Control+S");
    await p.waitForTimeout(400);
    const after = await p.getByRole("complementary", { name: "Sidebar" }).boundingBox();
    if (before.width === after.width) throw new Error("shortcut did not toggle");
    if (after.width < 100) await p.keyboard.press(process.platform === "darwin" ? "Shift+Meta+S" : "Shift+Control+S");
    await p.getByRole("button", { name: "New chat", exact: true }).first().click();
    await ask(p, "platform engineer jobs");
    await p.getByRole("region", { name: /Results for/ }).waitFor();
    await p.getByRole("button", { name: "New chat", exact: true }).first().click();
    await p.getByRole("region", { name: "Recents" }).getByRole("button", { name: "platform engineer jobs" }).click();
    await p.getByRole("region", { name: /Results for/ }).waitFor();
  });
  await check("old /chat link redirects home", async () => {
    await p.goto(`${B}/chat/`);
    await p.waitForURL(`${B}/`);
  });
  await ctx.close();
}

// ---------- signed-in, new user ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage(); cur = p; watch(p, "user");
  await p.goto(`${B}/login/`);
  await p.getByLabel("Email").fill("test.audit@example.com");
  await p.getByRole("button", { name: /sign in \(dev\)/i }).click();
  await check("sign-in lands on chat home", async () => { await p.waitForURL(`${B}/`); await p.getByRole("heading", { name: /which job/i }).waitFor(); });
  await check("no resume: resume-match offers an Attach button", async () => {
    await ask(p, "jobs that match my resume");
    await p.getByRole("log").getByRole("button", { name: "Attach resume" }).waitFor({ timeout: 8000 });
  });
  await check("unreadable PDF shows a failed resume state", async () => {
    await p.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "Test Empty.pdf", mimeType: "application/pdf", buffer: pdf([]) });
    await p.getByText(/couldn.t be read/).waitFor({ timeout: 20000 });
  });
  await check("non-PDF upload is rejected with a message", async () => {
    await p.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await p.getByRole("alert").getByText(/PDF and DOCX/).waitFor({ timeout: 8000 });
  });
  await check("good resume becomes ready, ranking works", async () => {
    await p.getByLabel("Attach resume (PDF or DOCX)").setInputFiles({ name: "Test Resume Audit.pdf", mimeType: "application/pdf", buffer: pdf(["Test Resume Audit", "- Built React and TypeScript apps with Next.js and Jest.", "- Node.js APIs with PostgreSQL and Docker on Azure."]) });
    await p.getByText(/Resume: .* ready/).waitFor({ timeout: 20000 });
    await ask(p, "which jobs fit my resume best?");
    await p.getByRole("region", { name: "Closest to your resume" }).last().waitFor({ timeout: 8000 });
  });
  await check("Job ID lookup, posting → match → report → tailor → tracker (prefilled)", async () => {
    const card = p.getByRole("button", { name: /Job ID/ }).first();
    const code = (await card.getAttribute("aria-label")).match(/HL-[A-Z0-9]{7}/)[0];
    await ask(p, `details for ${code}`);
    await p.getByRole("region", { name: `Job ${code}` }).getByRole("button").first().click();
    await p.getByRole("button", { name: "Match with my resume" }).click();
    const r = p.getByRole("dialog", { name: "Match report" });
    await r.getByRole("figure").waitFor({ timeout: 30000 });
    await r.getByRole("button", { name: /suggest bullets/i }).click();
    await r.getByText(/Grounded|No grounded bullets/).first().waitFor();
    const company = await r.getByLabel("Company").inputValue();
    if (!/Test Company/.test(company)) throw new Error(`company not prefilled: "${company}"`);
    await r.getByRole("button", { name: /add to tracker/i }).click();
    await r.getByRole("button", { name: /open tracker/i }).click();
    await p.getByRole("dialog", { name: "Application tracker" }).getByRole("cell", { name: company, exact: true }).waitFor();
    await p.keyboard.press("Escape");
  });
  await check("unknown Job ID explains", async () => {
    await ask(p, "HL-ZZZZZZZ");
    await p.getByText(/No posting with ID HL-ZZZZZZZ/).waitFor();
  });
  await check("help message", async () => { await ask(p, "hi"); await p.getByText(/I search a live pool/).waitFor(); });
  await check("new chat clears conversation", async () => {
    await p.getByRole("button", { name: "New chat" }).click();
    await p.getByRole("heading", { name: /which job/i }).waitFor();
  });
  await check("sign out clears chat and resume", async () => {
    await ask(p, "remote react");
    await p.getByRole("region", { name: /Results for/ }).waitFor();
    await p.getByRole("button", { name: "Sign out" }).click();
    await p.getByRole("heading", { name: /which job/i }).waitFor();
    if (await p.getByText(/Resume:/).count()) throw new Error("resume chip still shown after sign-out");
  });
  await ctx.close();
}

// ---------- mobile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); watch(p, "mobile");
  await p.goto(`${B}/?demo=1`);
  await check("mobile: search + posting modal fit the screen", async () => {
    await ask(p, "react jobs");
    await p.getByRole("button", { name: /Job ID/ }).first().click();
    const box = await p.getByRole("dialog", { name: "Job posting" }).boundingBox();
    if (!box || box.width > 390) throw new Error(`dialog width ${box?.width}`);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) throw new Error("horizontal overflow");
  });
  await p.screenshot({ path: "/tmp/mobile.png" });
  await ctx.close();
}
await browser.close();
console.log(problems.length ? `\n${problems.length} PROBLEM(S)` : "\nALL FLOWS OK");
process.exit(problems.length ? 1 : 0);
