import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./index.js";

const here = dirname(fileURLToPath(import.meta.url));
// Works from src/db (tsx) and dist/src/db (compiled).
export const MIGRATIONS_DIR = [resolve(here, "../../../../supabase/migrations"), resolve(here, "../../../../../supabase/migrations")].find(
  (p) => {
    try {
      readdirSync(p);
      return true;
    } catch {
      return false;
    }
  },
)!;

export async function migrate(db: Db, log: (m: string) => void = () => undefined): Promise<string[]> {
  await db.query(
    "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  await db.query("alter table public.schema_migrations enable row level security");
  const done = new Set((await db.query<{ name: string }>("select name from public.schema_migrations")).map((r) => r.name));
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
    await db.tx(async (q) => {
      await q.exec(sql);
      await q.query("insert into public.schema_migrations (name) values ($1)", [f]);
    });
    applied.push(f);
    log(`applied ${f}`);
  }
  return applied;
}

// CLI: `npm run migrate`
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { loadEnv } = await import("../env.js");
  const { createDb } = await import("./index.js");
  const env = loadEnv();
  const db = await createDb(env.DATABASE_URL);
  const applied = await migrate(db, (m) => process.stdout.write(`${m}\n`));
  process.stdout.write(applied.length ? `done (${applied.length})\n` : "up to date\n");
  await db.close();
}
