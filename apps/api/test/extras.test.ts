import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RESUME, USER_A, USER_B, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";

const json = (method: string, headers: Record<string, string>, body?: unknown) => ({
  method,
  headers: { ...headers, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("resume gaps from GitHub and LinkedIn", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let resumeId = "";
  let postingId = "";
  beforeAll(async () => {
    t = await setup({ LLM_RATE_LIMIT_PER_MINUTE: "60" });
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Extras");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    resumeId = (await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json()).document.id;
    const [row] = await t.db.query<{ id: string }>(
      `insert into public.postings (job_code, source, external_id, title, company, location, remote, url, description, tags)
       values ('HL-TESTEX1','test','test-ex-1','Test Extras Role','Test Company','Pune, India',false,'https://example.com/test-ex','Test posting. Requirements: Node.js, React.','{}') returning id`,
    );
    postingId = row!.id;
    await t.drain();
  });
  afterAll(() => t.db.close());

  const GITHUB = [
    "GitHub user: test-user",
    "Repository: test-ledger-sync (https://github.com/test-user/test-ledger-sync)",
    "Description: Test service that syncs ledgers between two databases",
    "Language: Go · Stars: 3",
    "Repository: test-chart-kit (https://github.com/test-user/test-chart-kit)",
    "Description: Test charting components for React",
    "Language: TypeScript",
  ].join("\n");

  it("suggests what the resume leaves out; accepted items reach the kit; rejected ones aren't offered again", async () => {
    const res = await t.app.request("/v1/profile/extras/suggest", json("POST", auth(USER_A), { source: "github", text: GITHUB }));
    expect(res.status).toBe(200);
    const { extras } = await res.json();
    expect(extras.map((e: { text: string }) => e.text)).toEqual([
      "test-ledger-sync: Test service that syncs ledgers between two databases",
      "test-chart-kit: Test charting components for React",
    ]);
    expect(extras[0]).toMatchObject({ source: "github", section: "Projects", ref: "https://github.com/test-user/test-ledger-sync", status: "suggested" });

    await t.app.request(`/v1/profile/extras/${extras[0].id}`, json("PATCH", auth(USER_A), { status: "accepted" }));
    await t.app.request(`/v1/profile/extras/${extras[1].id}`, json("PATCH", auth(USER_A), { status: "rejected" }));
    // Other people can't see or change them.
    expect((await (await t.app.request("/v1/profile/extras", { headers: auth(USER_B) })).json()).extras).toEqual([]);
    expect((await t.app.request(`/v1/profile/extras/${extras[0].id}`, json("PATCH", auth(USER_B), { status: "rejected" }))).status).toBe(404);

    // Asking again keeps the accepted one and doesn't bring back the rejected one.
    const again = (await (await t.app.request("/v1/profile/extras/suggest", json("POST", auth(USER_A), { source: "github", text: GITHUB }))).json()).extras;
    expect(again.map((e: { status: string; text: string }) => `${e.status}:${e.text.split(":")[0]}`)).toEqual(["accepted:test-ledger-sync"]);

    const kit = await t.app.request("/v1/apply-ai/kit", json("POST", auth(USER_A), { postingId, resumeId }));
    expect(kit.status).toBeLessThan(300);
    const parts = await t.db.query<{ kit_parts: { resume?: { resume: string } } }>("select kit_parts from public.applications where user_id = $1", [USER_A]);
    expect(JSON.stringify(parts)).toContain("test-ledger-sync");

    // Disconnecting GitHub deletes everything taken from it.
    const gone = await (await t.app.request("/v1/profile/extras?source=github", { method: "DELETE", headers: auth(USER_A) })).json();
    expect(gone.extras).toEqual([]);
  });

  it("reads a LinkedIn profile PDF (text only) and rejects other files", async () => {
    const pdf = makePdf(["Test Person", "Certification: Test Cloud Practitioner 2024", "Volunteer: Test mentoring at a coding club"]);
    const form = new FormData();
    form.set("file", new File([pdf], "Profile.pdf", { type: "application/pdf" }));
    const res = await t.app.request("/v1/profile/extras/linkedin", { method: "POST", headers: auth(USER_A), body: form });
    expect(res.status).toBe(200);
    const { extras } = await res.json();
    expect(extras.some((e: { section: string; source: string }) => e.section === "Certifications" && e.source === "linkedin")).toBe(true);
    const bad = new FormData();
    bad.set("file", new File([new TextEncoder().encode("not a pdf")], "x.pdf", { type: "application/pdf" }));
    expect((await t.app.request("/v1/profile/extras/linkedin", { method: "POST", headers: auth(USER_A), body: bad })).status).toBe(415);
  });
});
