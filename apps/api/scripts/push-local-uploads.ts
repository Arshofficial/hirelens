/* eslint-disable no-console -- CLI script: prints progress for the person running it */
/**
 * One-off: copy files that a local dev server saved to disk (apps/api/.data/uploads) into Supabase
 * Storage at the same paths, so the live app can open them. Safe to re-run (uploads upsert).
 *
 * Usage (keys only in your shell, never in a file you commit):
 *   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
 *   npm run push-local-uploads -w @hirelens/api
 * SUPABASE_URL is read from apps/api/.env if it isn't already set.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { SupabaseStorage } from "../src/services/storage.js";

if (!process.env.SUPABASE_URL && existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*SUPABASE_URL\s*=\s*(.+?)\s*$/);
    if (m) process.env.SUPABASE_URL = m[1]!.replace(/^["']|["']$/g, "");
  }
}
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (key && !/^(eyJ|sb_secret_)/.test(key.trim())) {
  console.error("That doesn't look like a service_role / secret key (it should start with eyJ… or sb_secret_…). Paste it again.");
  process.exit(1);
}
if (!url || !key) {
  console.error("Set SUPABASE_URL (in apps/api/.env) and SUPABASE_SERVICE_ROLE_KEY (in your shell) first.");
  process.exit(1);
}
const root = process.env.LOCAL_STORAGE_DIR ?? "./.data/uploads";
if (!existsSync(root)) {
  console.log(`No local uploads at ${root} — nothing to do.`);
  process.exit(0);
}

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const storage = new SupabaseStorage(url, key);
await storage.ensureBucket().catch((e: Error) => console.warn(`Bucket check: ${e.message}`));
const types: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
let n = 0;
for (const file of walk(root)) {
  const path = relative(root, file).split("\\").join("/");
  const ext = path.split(".").pop()!.toLowerCase();
  await storage.put(path, new Uint8Array(readFileSync(file)), types[ext] ?? "application/octet-stream");
  console.log(`uploaded ${path}`);
  n++;
}
console.log(`Done: ${n} file(s) copied to Supabase Storage. You can now delete ${root}.`);
