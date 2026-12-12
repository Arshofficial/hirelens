import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { AppError, RetryableError } from "../lib/errors.js";

export interface Storage {
  put(path: string, body: Uint8Array, contentType: string): Promise<void>;
  get(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
}

/** Supabase Storage over its REST API with the service role key (server-side only). */
export class SupabaseStorage implements Storage {
  constructor(
    private readonly url: string,
    private readonly serviceKey: string,
    private readonly bucket = "uploads",
  ) {}

  private endpoint(path: string) {
    return `${this.url}/storage/v1/object/${this.bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
  }

  private headers(extra: Record<string, string> = {}) {
    return { authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, ...extra };
  }

  /** Create the private bucket if it doesn't exist (idempotent; 409/400 "already exists" is fine). */
  async ensureBucket(): Promise<void> {
    const res = await fetch(`${this.url}/storage/v1/bucket`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false, file_size_limit: 5 * 1024 * 1024 }),
    });
    if (!res.ok && res.status !== 409 && res.status !== 400) throw new Error(`ensureBucket failed (${res.status})`);
  }

  async put(path: string, body: Uint8Array, contentType: string) {
    const res = await fetch(this.endpoint(path), {
      method: "POST",
      headers: this.headers({ "content-type": contentType, "x-upsert": "true" }),
      body: Buffer.from(body),
    });
    if (!res.ok) throw new AppError("UPSTREAM_ERROR", `Storage upload failed (${res.status})`);
  }

  async get(path: string) {
    const res = await fetch(this.endpoint(path), { headers: this.headers() });
    if (res.status >= 500) throw new RetryableError(`Storage download failed (${res.status})`);
    if (!res.ok) throw new AppError("NOT_FOUND", "Uploaded file not found in storage");
    return new Uint8Array(await res.arrayBuffer());
  }

  async remove(path: string) {
    await fetch(`${this.url}/storage/v1/object/${this.bucket}`, {
      method: "DELETE",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify({ prefixes: [path] }),
    });
  }
}

/** Local disk storage for dev/tests. */
export class LocalStorage implements Storage {
  constructor(private readonly root: string) {}
  private safe(path: string) {
    const p = normalize(path);
    if (p.startsWith("..") || p.startsWith("/")) throw new AppError("BAD_REQUEST", "Invalid storage path");
    return join(this.root, p);
  }
  async put(path: string, body: Uint8Array) {
    const full = this.safe(path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, body);
  }
  async get(path: string) {
    return new Uint8Array(await readFile(this.safe(path)));
  }
  async remove(path: string) {
    await rm(this.safe(path), { force: true });
  }
}
