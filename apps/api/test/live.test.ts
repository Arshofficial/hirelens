import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RESUME, USER_A, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";
import { contactFromResume } from "../src/services/live.js";

const post = (body: unknown = {}) => ({ method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify(body) });

describe("contact details from a resume", () => {
  it("reads name, email, phone and profile links", () => {
    const c = contactFromResume("Test Candidate\nPune, India | +91 98765 43210 | test.candidate@example.com\nlinkedin.com/in/test-candidate | github.com/testcand | https://test-portfolio.example.dev\n\nEXPERIENCE");
    expect(c).toMatchObject({
      fullName: "Test Candidate",
      firstName: "Test",
      lastName: "Candidate",
      email: "test.candidate@example.com",
      phone: "+91 98765 43210",
      linkedin: "https://linkedin.com/in/test-candidate",
      github: "https://github.com/testcand",
      website: "https://test-portfolio.example.dev",
    });
    expect(contactFromResume("EXPERIENCE\n- Built things", "test.account@example.com").email).toBe("test.account@example.com");
  });
});

describe("Live Apply session", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let live: Server;
  const seen: { auth?: string; body?: Record<string, unknown> }[] = [];
  let appId = "";
  beforeAll(async () => {
    live = createServer((req, res) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => {
        seen.push({ auth: req.headers.authorization, body: JSON.parse(data) });
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "a".repeat(24), token: "test-token", expiresAt: new Date(Date.now() + 60_000).toISOString() }));
      });
    });
    await new Promise<void>((r) => live.listen(0, "127.0.0.1", () => r()));
    const liveUrl = `http://127.0.0.1:${(live.address() as AddressInfo).port}`;
    t = await setup({ LLM_RATE_LIMIT_PER_MINUTE: "60", LIVE_URL: liveUrl, LIVE_SECRET: "test-live-secret-123456" });
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Live");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    const resumeId = (await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json()).document.id;
    const [row] = await t.db.query<{ id: string }>(
      `insert into public.postings (job_code, source, external_id, title, company, location, remote, url, description, tags)
       values ('HL-TESTLV1','test','test-lv1','Test Live Developer','Test Company','Remote',true,'https://example.com/test-lv1','Test posting: Node.js, React.','{}') returning id`,
    );
    await t.drain();
    appId = (await (await t.app.request("/v1/apply-ai/kit", post({ postingId: row!.id, resumeId }))).json()).application.id;
  });
  afterAll(async () => {
    live.close();
    await t.db.close();
  });

  it("opens a session with the job link, contact details, cover note, answers and resume", async () => {
    const res = await t.app.request(`/v1/applications/${appId}/live`, post({ viewport: { width: 390, height: 780 } }));
    expect(res.status).toBe(201);
    const out = await res.json();
    expect(out.streamUrl).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/sessions\/a{24}\/stream\?token=test-token$/);
    const sent = seen.pop()!;
    expect(sent.auth).toBe("Bearer test-live-secret-123456");
    expect(sent.body).toMatchObject({ url: "https://example.com/test-lv1", viewport: { width: 390, height: 780, mobile: true } });
    const fill = sent.body!.fill as { coverNote: string; fields: Record<string, string> };
    expect(fill.coverNote.length).toBeGreaterThan(20);
    expect((sent.body!.resume as { kind: string }).kind).toMatch(/html|file/);
  });

  it("is off when the Live service isn't configured", async () => {
    const off = await setup({});
    const res = await off.app.request(`/v1/applications/${appId}/live`, post({}));
    expect(res.status).toBeGreaterThanOrEqual(400);
    await off.db.close();
  });
});
