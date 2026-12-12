// One-command local run: embedded Postgres, offline mock LLM, dev sign-in, seeded demo.
// Usage: npm run local   → http://localhost:3000
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const env = {
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL ?? "pglite://./.data/pg",
  LLM_PROVIDER: process.env.LLM_PROVIDER ?? "mock",
  AUTH_MODE: "dev",
  LOG_LEVEL: process.env.LOG_LEVEL ?? "warn",
  WEB_ORIGINS: "http://localhost:3000",
  NEXT_PUBLIC_DEV_AUTH: "true",
  NEXT_PUBLIC_API_URL: "http://localhost:8787",
  NEXT_TELEMETRY_DISABLED: "1",
  // Live public job APIs by default (no keys needed). Offline Test data: JOB_SOURCES=sample
  JOB_SOURCES: process.env.JOB_SOURCES ?? "arbeitnow,remotive",
  POOL_TICK_MS: process.env.POOL_TICK_MS ?? "120000",
};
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
run("npm", ["run", "seed"]);

const procs = [
  spawn("npm", ["run", "dev", "-w", "@hirelens/api"], { stdio: "inherit", env }),
  spawn("npm", ["run", "dev", "-w", "@hirelens/web"], { stdio: "inherit", env }),
];
console.log("\n  HireLens → http://localhost:3000   (API http://localhost:8787)\n");
const stop = () => procs.forEach((p) => p.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
