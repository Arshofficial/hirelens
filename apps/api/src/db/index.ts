import pg from "pg";

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run a multi-statement script without parameters (migrations). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Plain transaction with the service connection (bypasses RLS — server-side jobs only). */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Transaction as `authenticated` with JWT claims set, so RLS policies apply. */
  asUser<T>(userId: string, fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly kind: "pg" | "pglite";
}

async function setUser(q: Queryable, userId: string) {
  await q.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  await q.query("set local role authenticated");
}

// ---------- node-postgres (Supabase) ----------
function createPgDb(url: string, max: number): Db {
  const ssl = /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false };
  const pool = new pg.Pool({ connectionString: url, max, ssl, idleTimeoutMillis: 30_000 });
  const q = async <T extends Row>(client: pg.Pool | pg.PoolClient, sql: string, params?: unknown[]) =>
    (await client.query(sql, params as unknown[])).rows as T[];

  const tx = async <T>(fn: (q: Queryable) => Promise<T>, userId?: string): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const scoped: Queryable = {
        query: (s, p) => q(client, s, p),
        exec: async (s) => void (await client.query(s)),
      };
      if (userId) await setUser(scoped, userId);
      const out = await fn(scoped);
      await client.query("commit");
      return out;
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  };

  return {
    kind: "pg",
    query: (s, p) => q(pool, s, p),
    exec: async (s) => void (await pool.query(s)),
    tx: (fn) => tx(fn),
    asUser: (userId, fn) => tx(fn, userId),
    close: () => pool.end(),
  };
}

// ---------- PGlite (embedded Postgres + pgvector for dev, tests, e2e) ----------
async function createPgliteDb(location: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite/vector");
  const dataDir = location === "memory" ? undefined : location;
  if (dataDir) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dataDir, { recursive: true });
  }
  const db = await PGlite.create({ ...(dataDir ? { dataDir } : {}), extensions: { vector } });

  const tx = async <T>(fn: (q: Queryable) => Promise<T>, userId?: string): Promise<T> =>
    db.transaction(async (t) => {
      const scoped: Queryable = {
        query: async <R extends Row>(s: string, p?: unknown[]) => (await t.query<R>(s, p)).rows,
        exec: async (s: string) => void (await t.exec(s)),
      };
      if (userId) await setUser(scoped, userId);
      return fn(scoped);
    });

  return {
    kind: "pglite",
    query: async <T extends Row>(s: string, p?: unknown[]) => (await db.query<T>(s, p)).rows,
    exec: async (s) => void (await db.exec(s)),
    tx: (fn) => tx(fn),
    asUser: (userId, fn) => tx(fn, userId),
    close: () => db.close(),
  };
}

export async function createDb(url: string, poolMax = 5): Promise<Db> {
  if (url.startsWith("pglite://")) return createPgliteDb(url.slice("pglite://".length));
  return createPgDb(url, poolMax);
}

export function toVector(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]`;
}
