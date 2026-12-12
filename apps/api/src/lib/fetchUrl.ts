import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { convert } from "html-to-text";
import { AppError, RetryableError } from "./errors.js";
import { cleanup } from "./parse.js";

const MAX_BYTES = 2 * 1024 * 1024;

/** Block SSRF: only public http(s) hosts. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol)) throw new AppError("BAD_REQUEST", "Only http(s) URLs are allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new AppError("BAD_REQUEST", "Could not resolve job description URL");
  for (const { address } of addrs) {
    if (isPrivateAddress(address)) throw new AppError("BAD_REQUEST", "URL points to a private network address");
  }
  return url;
}

export function isPrivateAddress(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const p = v4.split(".").map(Number);
  if (p.length !== 4 || p.some(Number.isNaN)) return false;
  const [a, b] = p as [number, number, number, number];
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export async function fetchJobDescription(raw: string, timeoutMs = 10_000): Promise<string> {
  const url = await assertPublicUrl(raw);
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "HireLensBot/0.1 (+https://github.com/Arshofficial/hirelens)", accept: "text/html,text/plain" },
    });
  } catch (e) {
    throw new RetryableError(`Fetch failed: ${(e as Error).message}`);
  }
  if (res.status >= 500 || res.status === 429) throw new RetryableError(`Fetch returned ${res.status}`);
  if (!res.ok) throw new AppError("BAD_REQUEST", `Job URL returned HTTP ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Job page is too large");
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Job page is too large");
  const type = res.headers.get("content-type") ?? "";
  const text = type.includes("html")
    ? convert(body, {
        wordwrap: false,
        selectors: [
          { selector: "a", options: { ignoreHref: true } },
          { selector: "img", format: "skip" },
          { selector: "nav", format: "skip" },
          { selector: "footer", format: "skip" },
          { selector: "script", format: "skip" },
          { selector: "style", format: "skip" },
        ],
      })
    : body;
  const out = cleanup(text);
  if (out.length < 40) throw new AppError("BAD_REQUEST", "Could not find job description text at that URL; paste it instead");
  return out.slice(0, 30_000);
}
