import { describe, expect, it } from "vitest";
import { countriesIn, eligibility, homeFromResume, homeFromTimeZone, wantsAbroad } from "../src/pool/geo.js";

const e = (location: string, remote: boolean, source = "greenhouse", country?: string) => eligibility("IN", { location, remote, source, country });

describe("location eligibility (candidate in India)", () => {
  it.each([
    ["Bengaluru, Karnataka, India", false, "local", true],
    ["Gurgaon", false, "local", true],
    ["Remote (India)", true, "remote", true],
    ["Worldwide", true, "remote", true],
    ["LATAM, Europe, USA, Canada, APAC", true, "remote", true],
    ["USA", true, "remote_restricted", false],
    ["Remote - EMEA", true, "remote_restricted", false],
    ["Paris", false, "abroad", false],
    ["Hybrid - London", false, "abroad", false],
    ["", false, "unknown", true],
  ] as const)("%s (remote=%s) → %s", (loc, remote, status, ok) => {
    const r = e(loc, remote);
    expect(r.status).toBe(status);
    expect(r.eligible).toBe(ok);
  });

  it("uses the source's default country for bare city names (Arbeitnow lists German cities)", () => {
    expect(e("Oldenburg", false, "arbeitnow")).toMatchObject({ status: "abroad", label: "On-site · Germany" });
    expect(e("Berlin", true, "arbeitnow")).toMatchObject({ status: "remote_restricted", label: "Remote · Germany only" });
    expect(e("Remote", true, "arbeitnow").status).toBe("unknown");
  });

  it("trusts a posting's own country code", () => {
    expect(e("Some City", false, "import", "in").status).toBe("local");
  });

  it("short aliases only count in capitals (no false 'us')", () => {
    expect([...countriesIn("thank us for the job in Gurgaon")]).toEqual(["IN"]);
    expect([...countriesIn("Remote, US")]).toEqual(["US"]);
  });
});

describe("where the candidate is", () => {
  it("reads the country from the resume header (city, state, +91)", () => {
    expect(homeFromResume("Test Candidate\nNoida, Uttar Pradesh | +91 98000 00000\nWorked with US clients")).toBe("IN");
    expect(homeFromResume("Test Candidate — Berlin, Germany — +49 170 000")).toBe("DE");
    expect(homeFromResume("Test Candidate\nReact developer")).toBeNull();
  });
  it("falls back to the device time zone", () => {
    expect(homeFromTimeZone("Asia/Calcutta")).toBe("IN");
    expect(homeFromTimeZone("Mars/Base")).toBeNull();
  });
  it("detects when the user wants jobs abroad", () => {
    expect(wantsAbroad("react jobs in berlin", "IN")).toBe(true);
    expect(wantsAbroad("I'm open to relocation", "IN")).toBe(true);
    expect(wantsAbroad("show all jobs including abroad", "IN")).toBe(true);
    expect(wantsAbroad("remote react jobs", "IN")).toBe(false);
    expect(wantsAbroad("jobs in bangalore", "IN")).toBe(false);
  });
});
