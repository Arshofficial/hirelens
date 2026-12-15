// One-command local run: embedded Postgres, offline mock LLM, dev sign-in, seeded demo.
// Usage: npm run local   → http://localhost:3000
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";

const env = {
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL ?? "pglite://./.data/pg",
  LLM_PROVIDER: process.env.LLM_PROVIDER ?? "mock",
  AUTH_MODE: "dev",
  LOG_LEVEL: process.env.LOG_LEVEL ?? "warn",
  WEB_ORIGINS: "http://localhost:3000",
  NEXT_PUBLIC_DEV_AUTH: "true",
  // Empty = the browser uses its own host on port 8787 (works on localhost and from other devices on the LAN).
  NEXT_PUBLIC_API_URL: "",
  NEXT_TELEMETRY_DISABLED: "1",
  // Live public job APIs by default (no keys needed). Offline Test data: JOB_SOURCES=sample
  JOB_SOURCES: process.env.JOB_SOURCES ?? "arbeitnow,remotive",
  POOL_TICK_MS: process.env.POOL_TICK_MS ?? "120000",
};
// apps/api/.env (if present) overrides the local defaults above, e.g. a Supabase DATABASE_URL.
if (existsSync("apps/api/.env")) {
  for (const line of readFileSync("apps/api/.env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] !== "") env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// With a Supabase project configured, use real auth (email/password, Google) instead of dev sign-in.
if (env.SUPABASE_URL && !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.warn(
    "\n  ⚠  Using the live Supabase database, but uploads would be saved only on this Mac.\n" +
      "     Add SUPABASE_SERVICE_ROLE_KEY to apps/api/.env so local uploads go to Supabase Storage too\n" +
      "     (otherwise the live site can't open files you upload locally).\n",
  );
}
if (env.SUPABASE_URL) {
  env.AUTH_MODE = env.AUTH_MODE === "dev" ? "supabase" : env.AUTH_MODE;
  env.NEXT_PUBLIC_DEV_AUTH = "false";
  env.NEXT_PUBLIC_SUPABASE_URL ??= env.SUPABASE_URL;
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 19)) {
  console.error(`Node ${process.versions.node} is too old. Use Node 22 (run: nvm install 22 && nvm use 22).`);
  process.exit(1);
}

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (!existsSync("node_modules")) run("npm", ["ci"]);
// Always rebuild the shared package: a stale dist/ breaks the API after an update.
run("npm", ["run", "build", "-w", "@hirelens/shared"]);
run("npm", ["run", "migrate"]); // creates/updates tables (embedded DB or Supabase)

const procs = [
  spawn("npm", ["run", "dev", "-w", "@hirelens/api"], { stdio: "inherit", env }),
  spawn("npm", ["run", "dev", "-w", "@hirelens/web"], { stdio: "inherit", env }),
];
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
console.log(`\n  Hirelens AI → http://localhost:3000   (API http://localhost:8787)${lan ? `\n  Same Wi-Fi → http://${lan}:3000` : ""}\n`);
const stop = () => procs.forEach((p) => p.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
