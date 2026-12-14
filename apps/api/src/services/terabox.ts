import { createHash, randomUUID } from "node:crypto";
import type { Storage } from "./storage.js";

/**
 * Terabox as file storage, through the endpoints its own web app uses (there is no official API).
 * Session values come from a logged-in browser on a dedicated Terabox account and live only in env vars:
 *   TERABOX_NDUS (cookie), TERABOX_JSTOKEN, TERABOX_BDSTOKEN.
 * The ndus cookie expires every few days; callers must treat every call as fallible and fall back.
 */
export type TeraboxConfig = {
  ndus: string;
  jsToken: string;
  bdstoken: string;
  root?: string; // folder in the Terabox drive, default /HireLens
  base?: string; // default https://www.1024terabox.com
  uploadHost?: string; // default https://szb-cdata.1024terabox.com
  fetchImpl?: typeof fetch;
};

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

export class TeraboxStorage implements Storage {
  private readonly base: string;
  private readonly uploadHost: string;
  private readonly root: string;
  private readonly f: typeof fetch;

  constructor(private readonly cfg: TeraboxConfig) {
    this.base = (cfg.base ?? "https://www.1024terabox.com").replace(/\/$/, "");
    this.uploadHost = (cfg.uploadHost ?? "https://szb-cdata.1024terabox.com").replace(/\/$/, "");
    this.root = (cfg.root ?? "/HireLens").replace(/\/$/, "");
    this.f = cfg.fetchImpl ?? fetch;
  }

  private headers(extra: Record<string, string> = {}) {
    return { "user-agent": UA, cookie: `ndus=${this.cfg.ndus}; PANWEB=1`, referer: `${this.base}/main?category=all`, origin: this.base, ...extra };
  }
  private q(params: Record<string, string>) {
    return new URLSearchParams({ app_id: "250528", web: "1", channel: "dubox", clienttype: "0", jsToken: this.cfg.jsToken, ...params }).toString();
  }
  private full(path: string) {
    return `${this.root}/${path.replace(/^\/+/, "")}`;
  }
  private static async json(res: Response, what: string): Promise<Record<string, unknown>> {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || (body.errno !== undefined && body.errno !== 0) || (body.error_code !== undefined && body.error_code !== 0))
      throw new Error(`Terabox ${what} failed (${res.status}, errno ${String(body.errno ?? body.error_code ?? "?")})`);
    return body;
  }

  /** Cheap check that the session still works. */
  async ping(): Promise<boolean> {
    try {
      const res = await this.f(`${this.base}/api/user/getinfo?${this.q({})}`, { headers: this.headers(), signal: AbortSignal.timeout(10_000) });
      await TeraboxStorage.json(res, "getinfo");
      return true;
    } catch {
      return false;
    }
  }

  async put(path: string, body: Uint8Array): Promise<void> {
    if (body.byteLength > 4 * 1024 * 1024) throw new Error("Terabox chunk too large (keep files under 4 MB)");
    const target = this.full(path);
    const md5 = createHash("md5").update(body).digest("hex");
    const blockList = JSON.stringify([md5]);
    const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
    const ct = { "content-type": "application/x-www-form-urlencoded" };

    // 1) precreate
    const pre = await TeraboxStorage.json(
      await this.f(`${this.base}/rest/2.0/xpan/file?${this.q({ method: "precreate", bdstoken: this.cfg.bdstoken })}`, {
        method: "POST",
        headers: this.headers(ct),
        body: form({ path: target, size: String(body.byteLength), block_list: blockList, autoinit: "1", rtype: "3" }),
        signal: AbortSignal.timeout(20_000),
      }),
      "precreate",
    );
    const uploadid = String(pre.uploadid ?? "");
    if (!uploadid) throw new Error("Terabox precreate returned no uploadid");
    const needed = Array.isArray(pre.block_list) ? (pre.block_list as unknown[]) : [0];

    // 2) upload the single block (skipped when Terabox already has these bytes)
    if (needed.length) {
      const fd = new FormData();
      fd.append("file", new Blob([Buffer.from(body)]), "blob");
      const up = await this.f(
        `${this.uploadHost}/rest/2.0/pcs/superfile2?${this.q({ method: "upload", uploadid, path: target, partseq: "0", uploadsign: "0", uploadClient: "web" })}`,
        { method: "POST", headers: this.headers(), body: fd, signal: AbortSignal.timeout(60_000) },
      );
      const ub = (await up.json().catch(() => ({}))) as { md5?: string; error_code?: number };
      if (!up.ok || ub.error_code) throw new Error(`Terabox upload failed (${up.status})`);
    }

    // 3) create
    await TeraboxStorage.json(
      await this.f(`${this.base}/rest/2.0/xpan/file?${this.q({ method: "create", bdstoken: this.cfg.bdstoken })}`, {
        method: "POST",
        headers: this.headers(ct),
        body: form({ path: target, size: String(body.byteLength), uploadid, block_list: blockList, isdir: "0", rtype: "3" }),
        signal: AbortSignal.timeout(20_000),
      }),
      "create",
    );
  }

  async get(path: string): Promise<Uint8Array> {
    // 1) ask for a download link (302 Location), 2) fetch it with the same User-Agent and cookie.
    const res = await this.f(`${this.base}/rest/2.0/pcs/file?${this.q({ method: "download", path: this.full(path) })}`, {
      headers: this.headers(),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    const dlink = res.headers.get("location");
    const final = dlink ? await this.f(dlink, { headers: this.headers(), signal: AbortSignal.timeout(30_000) }) : res;
    if (!final.ok) throw new Error(`Terabox download failed (${final.status})`);
    return new Uint8Array(await final.arrayBuffer());
  }

  async remove(path: string): Promise<void> {
    await TeraboxStorage.json(
      await this.f(`${this.base}/rest/2.0/xpan/file?${this.q({ method: "filemanager", opera: "delete", async: "0", bdstoken: this.cfg.bdstoken })}`, {
        method: "POST",
        headers: this.headers({ "content-type": "application/x-www-form-urlencoded" }),
        body: new URLSearchParams({ filelist: JSON.stringify([this.full(path)]) }).toString(),
        signal: AbortSignal.timeout(20_000),
      }),
      "delete",
    );
  }

  static newChunkName(): string {
    return randomUUID();
  }
}
