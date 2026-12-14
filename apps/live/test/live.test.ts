import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright-core";
import { isAllowedUrl, isPrivateIp } from "../src/guard.js";
import { LiveSession } from "../src/session.js";

describe("network guard", () => {
  it("blocks private, loopback and metadata addresses", () => {
    for (const ip of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "172.20.1.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "::ffff:10.1.1.1"]) expect(isPrivateIp(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "104.16.1.1", "2606:4700::1111"]) expect(isPrivateIp(ip)).toBe(false);
  });
  it("allows public http(s) only", async () => {
    const pub = async () => ["93.184.216.34"];
    const priv = async () => ["10.1.2.3"];
    expect(await isAllowedUrl("https://jobs.example.org/apply", pub)).toBe(true);
    expect(await isAllowedUrl("https://internal.example.net/", priv)).toBe(false);
    expect(await isAllowedUrl("http://localhost:8787/", pub)).toBe(false);
    expect(await isAllowedUrl("file:///etc/passwd", pub)).toBe(false);
    expect(await isAllowedUrl("http://169.254.169.254/latest/meta-data", pub)).toBe(false);
  });
});

const FORM = `<!doctype html><html><body>
<h1>Test Employer – Apply</h1>
<form>
  <label for="fn">First Name</label><input id="fn" name="first_name">
  <label for="ln">Last Name</label><input id="ln" name="last_name">
  <label>Email <input type="email" name="email"></label>
  <label>Phone <input type="tel" name="phone"></label>
  <label>LinkedIn Profile <input name="urls[LinkedIn]"></label>
  <label>Website <input name="website" value="https://already-filled.example"></label>
  <label>Resume/CV <input type="file" name="resume" id="resume"></label>
  <label>Cover Letter <textarea name="cover_letter"></textarea></label>
  <label>Why do you want to work at Test Employer? <textarea name="q1"></textarea></label>
  <label>Password <input type="password" name="pw"></label>
  <button type="submit">Submit application</button>
</form></body></html>`;

describe("Live Apply session (real browser)", () => {
  let server: Server;
  let url = "";
  let browser: Browser;
  beforeAll(async () => {
    server = createServer((_req, res) => res.end(FORM));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/apply`;
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true });
  });
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("fills empty fields, attaches the resume, streams frames and never submits", async () => {
    const sent: (Buffer | string)[] = [];
    const ws = { readyState: 1, send: (d: Buffer | string) => sent.push(d), on: () => undefined, close: () => undefined };
    let closedId = "";
    const s = new LiveSession(
      {
        url,
        viewport: { width: 390, height: 780, mobile: true },
        fill: {
          fields: { firstName: "Test", lastName: "Candidate", email: "test.candidate@example.com", phone: "+91 90000 00000", linkedin: "https://linkedin.com/in/test-candidate", website: "https://test.example" },
          coverNote: "Test cover note for Test Employer.",
          answers: [{ question: "Why do you want to work at Test Employer?", answer: "Test answer: the mission fits my experience." }],
        },
        resume: { name: "Test Resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") },
      },
      (id) => (closedId = id),
      async () => true, // the test form is on localhost
    );
    await s.start(browser);
    s.attach(ws as never);
    await new Promise((r) => setTimeout(r, 1500));
    const page = s.currentPage;
    const val = (sel: string) => page.locator(sel).inputValue();
    expect(await val("#fn")).toBe("Test");
    expect(await val("#ln")).toBe("Candidate");
    expect(await val('input[name="email"]')).toBe("test.candidate@example.com");
    expect(await val('input[name="phone"]')).toBe("+91 90000 00000");
    expect(await val('input[name="urls[LinkedIn]"]')).toContain("linkedin.com/in/test-candidate");
    expect(await val('input[name="website"]')).toBe("https://already-filled.example"); // not overwritten
    expect(await val('textarea[name="cover_letter"]')).toBe("Test cover note for Test Employer.");
    expect(await val('textarea[name="q1"]')).toContain("Test answer");
    expect(await val('input[name="pw"]')).toBe(""); // passwords are left to the user
    expect(await page.locator("#resume").evaluate((el) => (el as HTMLInputElement).files?.[0]?.name)).toBe("Test Resume.pdf");
    expect(page.url()).toBe(url); // nothing was submitted
    expect(sent.some((d) => Buffer.isBuffer(d) && d[0] === 0xff && d[1] === 0xd8)).toBe(true); // JPEG frames
    const status = sent.filter((d) => typeof d === "string").map((d) => JSON.parse(d as string)).filter((m) => m.t === "status").pop();
    expect(status.resume).toBe(true);
    expect(status.filled.length).toBeGreaterThanOrEqual(7);
    await s.close();
    expect(closedId).toBe(s.id);
  }, 60_000);

  it("when the browser drops mid-session, a backup provider reopens the page and refills it", async () => {
    const sent: string[] = [];
    const ws = { readyState: 1, send: (d: unknown) => typeof d === "string" && sent.push(d), on: () => undefined, close: () => undefined };
    const first = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true });
    const providers = [
      { name: "browserless" as const, open: async () => first },
      { name: "cloudflare" as const, open: () => chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true }) },
    ];
    const s = new LiveSession(
      { url, viewport: { width: 1280, height: 800, mobile: false }, fill: { fields: { email: "test.backup@example.com" } } },
      () => undefined,
      async () => true,
    );
    await s.start(providers);
    s.attach(ws as never);
    expect(s.provider).toBe("browserless");
    await first.close(); // e.g. Browserless's 2-minute cap
    await expect.poll(() => s.provider, { timeout: 20_000 }).toBe("cloudflare");
    await expect.poll(() => s.currentPage.locator('input[name="email"]').inputValue().catch(() => ""), { timeout: 20_000 }).toBe("test.backup@example.com");
    expect(sent.map((m) => JSON.parse(m)).some((m) => m.t === "notice" && /backup browser/.test(m.text))).toBe(true);
    await s.close();
  }, 60_000);

  it("test clock: after its 2-minute slot a browser hands over to the backup, and the whole session stops at 5 minutes", async () => {
    const sent: string[] = [];
    const ws = { readyState: 1, send: (d: unknown) => typeof d === "string" && sent.push(d), on: () => undefined, close: () => undefined };
    const launch = () => chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome", headless: true });
    const s = new LiveSession(
      { url, viewport: { width: 1280, height: 800, mobile: false }, fill: { fields: { email: "test.clock@example.com" } } },
      () => undefined,
      async () => true,
    );
    s.segmentMs = 1500; // stands in for 2 minutes
    s.maxMs = 4000; // stands in for 5 minutes
    await s.start([
      { name: "browserless" as const, open: launch },
      { name: "cloudflare" as const, open: launch },
    ]);
    s.attach(ws as never);
    expect(s.provider).toBe("browserless");
    await expect.poll(() => s.provider, { timeout: 20_000 }).toBe("cloudflare");
    await expect.poll(() => s.currentPage.locator('input[name="email"]').inputValue().catch(() => ""), { timeout: 20_000 }).toBe("test.clock@example.com");
    const msgs = sent.map((m) => JSON.parse(m));
    expect(msgs.some((m) => m.t === "notice" && /2 minutes up/.test(m.text))).toBe(true);
    const clocks = msgs.filter((m) => m.t === "clock");
    expect(clocks.length).toBeGreaterThan(0);
    expect(clocks.at(-1).endsAt - s.createdAt).toBe(4000);
    await s.close();
  }, 60_000);
});
